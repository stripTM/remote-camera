import type { IceServer } from '@remote-camera/shared';

const DEFAULT_ICE_SERVERS: IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

/** Lee la variable ICE_SERVERS (array JSON). Ahí se añade el servidor TURN. */
export function readIceServers(json: string | undefined): IceServer[] {
  if (!json) {
    return DEFAULT_ICE_SERVERS;
  }
  const iceServers: unknown = JSON.parse(json);
  if (!Array.isArray(iceServers)) {
    throw new Error('ICE_SERVERS debe ser un array JSON, p. ej. [{"urls":"stun:..."}]');
  }
  return iceServers as IceServer[];
}
