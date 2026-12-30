import type { IceServer, PeerSignal } from '@remote-camera/shared';
import { joinRoom, type SignalingChannel } from '../shared/signalingChannel';

export type ReceptionStatus =
  | 'connecting'
  | 'waiting-camera'
  | 'negotiating'
  | 'live'
  | 'interrupted'
  | 'unreachable'
  | 'replaced';

/** Recibe la emisión de la cámara de la sala. Siempre es la cámara quien inicia. */
export class Reception {
  private readonly channel: SignalingChannel;
  private connection: RTCPeerConnection | null = null;
  private sessionId = '';
  private iceServers: IceServer[] = [];

  constructor(
    roomCode: string,
    private readonly onStatus: (status: ReceptionStatus) => void,
    private readonly onStream: (stream: MediaStream | null) => void,
  ) {
    onStatus('connecting');
    this.channel = joinRoom(roomCode, 'viewer', {
      onMessage: (message) => {
        switch (message.type) {
          case 'room.joined':
            this.iceServers = message.payload.iceServers;
            this.disconnect('waiting-camera');
            break;
          case 'peer.joined':
            onStatus('negotiating');
            break;
          case 'peer.left':
            this.disconnect('waiting-camera');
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

  stop(): void {
    this.connection?.close();
    this.channel.close();
  }

  private async handleSignal(signal: PeerSignal): Promise<void> {
    if (signal.description?.type === 'offer') {
      this.openConnection(signal.sessionId);
    }
    const { connection } = this;
    if (!connection || signal.sessionId !== this.sessionId) {
      return;
    }
    try {
      if (signal.description) {
        await connection.setRemoteDescription(signal.description);
        await connection.setLocalDescription();
        this.channel.signal({
          sessionId: signal.sessionId,
          description: connection.localDescription!.toJSON(),
        });
      } else if (signal.candidate) {
        await connection.addIceCandidate(signal.candidate);
      }
    } catch (error) {
      // Cerrar una conexión a medio negociar rechaza sus promesas: eso es normal.
      if (connection === this.connection) {
        console.error('Error al negociar la conexión', error);
        this.onStatus('unreachable');
      }
    }
  }

  private openConnection(sessionId: string): void {
    this.connection?.close();
    const connection = new RTCPeerConnection({ iceServers: this.iceServers });
    const stream = new MediaStream();
    this.connection = connection;
    this.sessionId = sessionId;

    connection.ontrack = ({ track }) => {
      stream.addTrack(track);
      this.onStream(stream);
    };
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.channel.signal({ sessionId, candidate: candidate.toJSON() });
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') {
        this.onStatus('live');
      } else if (connection.connectionState === 'disconnected') {
        this.onStatus('interrupted');
      } else if (connection.connectionState === 'failed') {
        this.onStatus('unreachable');
      }
    };
  }

  private disconnect(status: ReceptionStatus): void {
    this.connection?.close();
    this.connection = null;
    this.onStream(null);
    this.onStatus(status);
  }
}
