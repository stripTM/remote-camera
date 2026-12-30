import {
  REPLACED_CLOSE_CODE,
  type PeerSignal,
  type Role,
  type ServerToClientMessage,
} from '@remote-camera/shared';

const RECONNECT_DELAY_MS = 2000;

export interface SignalingHandlers {
  onMessage(message: ServerToClientMessage): void;
  /** Se ha perdido la conexión con el servidor; se reintenta sola. */
  onDisconnect(): void;
  /** Otro dispositivo ha ocupado nuestro sitio; no se reintenta. */
  onReplaced(): void;
}

export interface SignalingChannel {
  signal(payload: PeerSignal): void;
  close(): void;
}

export function joinRoom(
  roomCode: string,
  role: Role,
  handlers: SignalingHandlers,
): SignalingChannel {
  let socket: WebSocket;
  let reconnectTimer: number | undefined;
  let isClosed = false;

  function open(): void {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${protocol}://${location.host}/ws`);
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: 'room.join', payload: { roomCode, role } }));
    socket.onmessage = ({ data }) => {
      if (!isClosed) {
        handlers.onMessage(JSON.parse(data) as ServerToClientMessage);
      }
    };
    socket.onclose = ({ code }) => {
      if (isClosed) {
        return;
      }
      if (code === REPLACED_CLOSE_CODE) {
        isClosed = true;
        handlers.onReplaced();
        return;
      }
      handlers.onDisconnect();
      reconnectTimer = window.setTimeout(open, RECONNECT_DELAY_MS);
    };
  }

  open();

  return {
    signal(payload) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'peer.signal', payload }));
      }
    },
    close() {
      isClosed = true;
      window.clearTimeout(reconnectTimer);
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'room.leave' }));
      }
      socket.close();
    },
  };
}
