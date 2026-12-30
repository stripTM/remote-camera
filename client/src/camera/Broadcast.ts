import type { IceServer, PeerSignal } from '@remote-camera/shared';
import { joinRoom, type SignalingChannel } from '../shared/signalingChannel';

const RETRY_DELAY_MS = 2000;

export type BroadcastStatus =
  | 'connecting'
  | 'waiting-viewer'
  | 'live'
  | 'unreachable'
  | 'replaced';

/**
 * Emite las pistas del móvil hacia el visor de la sala. Cada vez que aparece un
 * visor (o falla la conexión) se negocia una sesión WebRTC nueva desde cero.
 */
export class Broadcast {
  private readonly channel: SignalingChannel;
  private connection: RTCPeerConnection | null = null;
  private sessionId = '';
  private iceServers: IceServer[] = [];
  private retryTimer: number | undefined;

  constructor(
    roomCode: string,
    private videoTrack: MediaStreamTrack,
    private audioTrack: MediaStreamTrack | null,
    private readonly onStatus: (status: BroadcastStatus) => void,
  ) {
    onStatus('connecting');
    this.channel = joinRoom(roomCode, 'camera', {
      onMessage: (message) => {
        switch (message.type) {
          case 'room.joined':
            this.iceServers = message.payload.iceServers;
            this.disconnect('waiting-viewer');
            break;
          case 'peer.joined':
            void this.connect();
            break;
          case 'peer.left':
            this.disconnect('waiting-viewer');
            break;
          case 'peer.signal':
            void this.handleSignal(message.payload);
        }
      },
      // Si el vídeo ya fluye, sigue haciéndolo aunque caiga el servidor.
      onDisconnect: () => {
        if (this.connection?.connectionState !== 'connected') {
          this.disconnect('connecting');
        }
      },
      onReplaced: () => this.disconnect('replaced'),
    });
  }

  async setVideoTrack(track: MediaStreamTrack): Promise<void> {
    this.videoTrack = track;
    await this.findSender('video')?.replaceTrack(track);
  }

  async setAudioTrack(track: MediaStreamTrack | null): Promise<void> {
    this.audioTrack = track;
    await this.findSender('audio')?.replaceTrack(track);
  }

  stop(): void {
    this.closeConnection();
    this.channel.close();
  }

  private async connect(): Promise<void> {
    this.disconnect('connecting');
    const sessionId = createSessionId();
    const connection = new RTCPeerConnection({ iceServers: this.iceServers });
    this.sessionId = sessionId;
    this.connection = connection;

    // El canal de audio se reserva siempre: así el micrófono se puede encender
    // y apagar sin volver a negociar.
    connection.addTransceiver(this.videoTrack, { direction: 'sendonly' });
    connection.addTransceiver(this.audioTrack ?? 'audio', { direction: 'sendonly' });

    connection.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.channel.signal({ sessionId, candidate: candidate.toJSON() });
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') {
        this.onStatus('live');
      } else if (connection.connectionState === 'disconnected') {
        this.onStatus('connecting');
      } else if (connection.connectionState === 'failed') {
        this.onStatus('unreachable');
        this.retryTimer = window.setTimeout(() => void this.connect(), RETRY_DELAY_MS);
      }
    };

    try {
      await connection.setLocalDescription();
      this.channel.signal({ sessionId, description: connection.localDescription!.toJSON() });
    } catch (error) {
      this.reportUnlessStale(connection, error);
    }
  }

  private async handleSignal({ sessionId, description, candidate }: PeerSignal): Promise<void> {
    const { connection } = this;
    if (!connection || sessionId !== this.sessionId) {
      return;
    }
    try {
      if (description) {
        await connection.setRemoteDescription(description);
      } else if (candidate) {
        await connection.addIceCandidate(candidate);
      }
    } catch (error) {
      this.reportUnlessStale(connection, error);
    }
  }

  private findSender(kind: 'audio' | 'video'): RTCRtpSender | undefined {
    return this.connection
      ?.getTransceivers()
      .find(({ receiver }) => receiver.track.kind === kind)?.sender;
  }

  private disconnect(status: BroadcastStatus): void {
    this.closeConnection();
    this.onStatus(status);
  }

  private closeConnection(): void {
    window.clearTimeout(this.retryTimer);
    this.connection?.close();
    this.connection = null;
  }

  /** Cerrar una conexión a medio negociar rechaza sus promesas: eso es normal. */
  private reportUnlessStale(connection: RTCPeerConnection, error: unknown): void {
    if (connection === this.connection) {
      console.error('Error al negociar la conexión', error);
      this.onStatus('unreachable');
    }
  }
}

/** crypto.randomUUID no existe en algunos navegadores móviles antiguos. */
function createSessionId(): string {
  return crypto.getRandomValues(new Uint32Array(3)).join('-');
}
