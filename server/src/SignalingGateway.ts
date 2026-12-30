import type { Server as HttpServer } from 'node:http';
import {
  isRoomCode,
  REPLACED_CLOSE_CODE,
  type ClientToServerMessage,
  type IceServer,
  type Role,
  type ServerToClientMessage,
} from '@remote-camera/shared';
import { WebSocket, WebSocketServer } from 'ws';

/** El proxy de Fly corta las conexiones inactivas a los 60 s. */
const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_MESSAGE_BYTES = 64 * 1024;

type Room = Partial<Record<Role, WebSocket>>;

interface Seat {
  roomCode: string;
  role: Role;
}

export interface SignalingOptions {
  iceServers: IceServer[];
}

function otherRole(role: Role): Role {
  return role === 'camera' ? 'viewer' : 'camera';
}

/**
 * Pone en contacto a la cámara y al visor de cada sala para que negocien una
 * conexión WebRTC. El vídeo nunca pasa por aquí: va directo entre ambos.
 */
export class SignalingGateway {
  private readonly webSocketServer: WebSocketServer;
  private readonly rooms = new Map<string, Room>();
  private readonly seats = new Map<WebSocket, Seat>();
  private readonly responsiveSockets = new WeakSet<WebSocket>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    httpServer: HttpServer,
    private readonly options: SignalingOptions,
  ) {
    this.webSocketServer = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      maxPayload: MAX_MESSAGE_BYTES,
    });
    this.webSocketServer.on('connection', (socket) => this.handleConnection(socket));
    this.heartbeat = setInterval(() => this.dropDeadSockets(), HEARTBEAT_INTERVAL_MS);
  }

  close(): void {
    clearInterval(this.heartbeat);
    this.webSocketServer.close();
  }

  private handleConnection(socket: WebSocket): void {
    this.responsiveSockets.add(socket);
    socket.on('pong', () => this.responsiveSockets.add(socket));
    socket.on('message', (rawMessage) => this.handleMessage(socket, rawMessage.toString()));
    socket.on('close', () => this.leave(socket));
    // Sin este manejador, un mensaje demasiado grande tumbaría el proceso.
    socket.on('error', (error) => console.warn('WebSocket error:', error.message));
  }

  private handleMessage(socket: WebSocket, rawMessage: string): void {
    const message = this.parse(rawMessage);
    if (message?.type === 'room.join') {
      const { roomCode, role } = message.payload ?? {};
      if (isRoomCode(roomCode) && (role === 'camera' || role === 'viewer')) {
        this.join(socket, { roomCode, role });
      }
    } else if (message?.type === 'room.leave') {
      this.leave(socket);
    } else if (message?.type === 'peer.signal') {
      const peer = this.findPeer(socket);
      if (peer) {
        this.send(peer, { type: 'peer.signal', payload: message.payload });
      }
    }
  }

  private join(socket: WebSocket, seat: Seat): void {
    if (this.seats.has(socket)) {
      return;
    }
    const room = this.rooms.get(seat.roomCode) ?? {};
    const previousOccupant = room[seat.role];
    room[seat.role] = socket;
    this.rooms.set(seat.roomCode, room);
    this.seats.set(socket, seat);

    if (previousOccupant) {
      this.seats.delete(previousOccupant);
      previousOccupant.close(REPLACED_CLOSE_CODE);
    }

    this.send(socket, { type: 'room.joined', payload: { iceServers: this.options.iceServers } });
    const peer = room[otherRole(seat.role)];
    if (peer) {
      this.send(socket, { type: 'peer.joined' });
      this.send(peer, { type: 'peer.joined' });
    }
  }

  private leave(socket: WebSocket): void {
    const seat = this.seats.get(socket);
    if (!seat) {
      return;
    }
    const peer = this.findPeer(socket);
    this.seats.delete(socket);
    if (peer) {
      delete this.rooms.get(seat.roomCode)?.[seat.role];
      this.send(peer, { type: 'peer.left' });
    } else {
      this.rooms.delete(seat.roomCode);
    }
  }

  private findPeer(socket: WebSocket): WebSocket | undefined {
    const seat = this.seats.get(socket);
    return seat && this.rooms.get(seat.roomCode)?.[otherRole(seat.role)];
  }

  private dropDeadSockets(): void {
    for (const socket of this.webSocketServer.clients) {
      if (!this.responsiveSockets.has(socket)) {
        socket.terminate();
        continue;
      }
      this.responsiveSockets.delete(socket);
      socket.ping();
    }
  }

  private parse(rawMessage: string): ClientToServerMessage | null {
    try {
      return JSON.parse(rawMessage) as ClientToServerMessage | null;
    } catch {
      return null;
    }
  }

  private send(socket: WebSocket, message: ServerToClientMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
