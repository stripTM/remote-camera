import { isRoomCode, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@remote-camera/shared';

/** El código viaja en el fragmento de la URL, que no llega a los logs del servidor. */
export function readRoomCode(): string | null {
  const candidate = location.hash.slice(1);
  return isRoomCode(candidate) ? candidate : null;
}

export function createRoomCode(): string {
  // Se descartan los bytes altos para que todos los caracteres sean equiprobables.
  const unbiasedLimit = 256 - (256 % ROOM_CODE_ALPHABET.length);
  let roomCode = '';
  while (roomCode.length < ROOM_CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < unbiasedLimit) {
      roomCode += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
    }
  }
  return roomCode;
}
