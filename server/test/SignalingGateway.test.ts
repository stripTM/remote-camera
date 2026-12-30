import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  REPLACED_CLOSE_CODE,
  type ClientToServerMessage,
  type Role,
  type ServerToClientMessage,
} from '@remote-camera/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { SignalingGateway } from '../src/SignalingGateway.js';

const ROOM = 'abcdefghjkmn';
const OTHER_ROOM = 'zzzzzzzzzzzz';
const ICE_SERVERS = [{ urls: 'stun:example.test' }];

/** Guarda los mensajes desde el principio para no perder los inmediatos. */
class Participant {
  readonly socket: WebSocket;
  private readonly inbox: ServerToClientMessage[] = [];

  constructor(port: number) {
    this.socket = new WebSocket(`ws://localhost:${port}/ws`);
    this.socket.on('message', (raw) => this.inbox.push(JSON.parse(raw.toString())));
  }

  send(message: ClientToServerMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  async receive(): Promise<ServerToClientMessage> {
    while (this.inbox.length === 0) {
      await once(this.socket, 'message');
    }
    return this.inbox.shift()!;
  }

  /** Un ping de ida y vuelta garantiza que el servidor ya procesó lo anterior. */
  async drain(): Promise<ServerToClientMessage[]> {
    this.socket.ping();
    await once(this.socket, 'pong');
    return this.inbox.splice(0);
  }
}

describe('SignalingGateway', () => {
  let httpServer: Server;
  let gateway: SignalingGateway;
  let participants: Participant[];

  beforeEach(async () => {
    participants = [];
    httpServer = createServer();
    gateway = new SignalingGateway(httpServer, { iceServers: ICE_SERVERS });
    httpServer.listen(0);
    await once(httpServer, 'listening');
  });

  afterEach(() => {
    participants.forEach(({ socket }) => socket.terminate());
    gateway.close();
    httpServer.close();
  });

  async function connect(): Promise<Participant> {
    const participant = new Participant((httpServer.address() as AddressInfo).port);
    participants.push(participant);
    await once(participant.socket, 'open');
    return participant;
  }

  async function join(role: Role, roomCode = ROOM): Promise<Participant> {
    const participant = await connect();
    participant.send({ type: 'room.join', payload: { roomCode, role } });
    expect(await participant.receive()).toEqual({
      type: 'room.joined',
      payload: { iceServers: ICE_SERVERS },
    });
    return participant;
  }

  it('tells both sides when the room is complete and relays signals', async () => {
    const viewer = await join('viewer');
    const camera = await join('camera');
    expect(await viewer.receive()).toEqual({ type: 'peer.joined' });
    expect(await camera.receive()).toEqual({ type: 'peer.joined' });

    const signal: ClientToServerMessage = {
      type: 'peer.signal',
      payload: { sessionId: 's1', description: { type: 'offer', sdp: 'v=0' } },
    };
    camera.send(signal);
    expect(await viewer.receive()).toEqual(signal);
  });

  it('keeps rooms isolated', async () => {
    const viewer = await join('viewer');
    const stranger = await join('camera', OTHER_ROOM);
    stranger.send({ type: 'peer.signal', payload: { sessionId: 's1' } });
    await stranger.drain();
    expect(await viewer.drain()).toEqual([]);
  });

  it('notifies the viewer when the camera leaves', async () => {
    const viewer = await join('viewer');
    const camera = await join('camera');
    await viewer.receive();
    camera.socket.close();
    expect(await viewer.receive()).toEqual({ type: 'peer.left' });
  });

  it('notifies the viewer on room.leave without waiting for the socket to close', async () => {
    const viewer = await join('viewer');
    const camera = await join('camera');
    await viewer.receive();
    camera.send({ type: 'room.leave' });
    expect(await viewer.receive()).toEqual({ type: 'peer.left' });
    expect(camera.socket.readyState).toBe(WebSocket.OPEN);
  });

  it('lets a new camera replace the old one without a peer.left', async () => {
    const viewer = await join('viewer');
    const oldCamera = await join('camera');
    await viewer.receive();

    const oldCameraClosed = once(oldCamera.socket, 'close');
    await join('camera');

    expect((await oldCameraClosed)[0]).toBe(REPLACED_CLOSE_CODE);
    expect(await viewer.receive()).toEqual({ type: 'peer.joined' });
    expect(await viewer.drain()).toEqual([]);
  });

  it('ignores malformed messages and invalid room codes', async () => {
    const participant = await connect();
    for (const raw of ['not json', 'null', '{"type":"room.join"}']) {
      participant.socket.send(raw);
    }
    participant.send({ type: 'room.join', payload: { roomCode: 'corto', role: 'viewer' } });
    expect(await participant.drain()).toEqual([]);
  });
});
