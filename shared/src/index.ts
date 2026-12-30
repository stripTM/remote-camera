export type Role = 'camera' | 'viewer';

/** Sin caracteres ambiguos (0/o, 1/l/i), por si hay que teclear el enlace. */
export const ROOM_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const ROOM_CODE_LENGTH = 12;

export function isRoomCode(candidate: unknown): candidate is string {
  return (
    typeof candidate === 'string' &&
    candidate.length === ROOM_CODE_LENGTH &&
    [...candidate].every((character) => ROOM_CODE_ALPHABET.includes(character))
  );
}

/** Cierre del WebSocket cuando otro dispositivo ocupa el mismo papel en la sala. */
export const REPLACED_CLOSE_CODE = 4001;

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Negociación WebRTC. El servidor la reenvía sin interpretarla.
 * `sessionId` identifica cada intento, para descartar mensajes de uno anterior.
 */
export interface PeerSignal {
  sessionId: string;
  description?: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string };
  candidate?: {
    candidate?: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
}

export type ClientToServerMessage =
  | { type: 'room.join'; payload: { roomCode: string; role: Role } }
  /** Aviso explícito: el proxy de Fly retrasa unos 5 s el cierre del WebSocket. */
  | { type: 'room.leave' }
  | { type: 'peer.signal'; payload: PeerSignal };

export type ServerToClientMessage =
  | { type: 'room.joined'; payload: { iceServers: IceServer[] } }
  | { type: 'peer.joined' }
  | { type: 'peer.left' }
  | { type: 'peer.signal'; payload: PeerSignal };
