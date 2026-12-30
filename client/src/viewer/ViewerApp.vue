<script setup lang="ts">
import QRCode from 'qrcode';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { createRoomCode, readRoomCode } from '../shared/roomCode';
import { Reception, type ReceptionStatus } from './Reception';

const STATUS_TEXT: Record<ReceptionStatus, string> = {
  connecting: 'Conectando con el servidor…',
  'waiting-camera': 'Esperando al móvil',
  negotiating: 'Móvil encontrado, abriendo el vídeo…',
  live: 'En directo',
  interrupted: 'Se ha cortado la señal, recuperándola…',
  unreachable:
    'No hay camino directo entre el móvil y este ordenador. Conecta los dos a la misma wifi; se reintenta solo.',
  replaced: 'Este visor se ha abierto en otra pestaña u ordenador.',
};

const status = ref<ReceptionStatus>('connecting');
const stream = ref<MediaStream | null>(null);
const isMuted = ref(true);
const isMirrored = ref(false);
const isLinkCopied = ref(false);
const qrSvg = ref('');
const cameraUrl = ref('');
const screen = useTemplateRef<HTMLElement>('screen');
const video = useTemplateRef<HTMLVideoElement>('video');
let reception: Reception | null = null;

const isShowingVideo = computed(
  () => stream.value !== null && (status.value === 'live' || status.value === 'interrupted'),
);

watch([stream, video], () => {
  if (video.value) {
    video.value.srcObject = stream.value;
  }
});

onMounted(async () => {
  // El código queda en la URL: al recargar o guardar en favoritos, sirve el mismo QR.
  const roomCode = readRoomCode() ?? createRoomCode();
  history.replaceState(null, '', `#${roomCode}`);
  enterRoom(roomCode);
  await showCameraLink(roomCode);
});

onBeforeUnmount(() => reception?.stop());

function enterRoom(roomCode: string): void {
  reception?.stop();
  reception = new Reception(
    roomCode,
    (newStatus) => (status.value = newStatus),
    (newStream) => (stream.value = newStream),
  );
}

async function showCameraLink(roomCode: string): Promise<void> {
  const url = new URL('/camera.html', location.href);
  if (['localhost', '127.0.0.1'].includes(url.hostname) && import.meta.env.DEV) {
    url.hostname = __LAN_ADDRESS__;
  }
  url.hash = roomCode;
  cameraUrl.value = url.href;
  qrSvg.value = await QRCode.toString(url.href, {
    type: 'svg',
    margin: 0,
    color: { dark: '#06231b', light: '#0000' },
  });
}

async function renewLink(): Promise<void> {
  const roomCode = createRoomCode();
  history.replaceState(null, '', `#${roomCode}`);
  isLinkCopied.value = false;
  enterRoom(roomCode);
  await showCameraLink(roomCode);
}

async function copyLink(): Promise<void> {
  await navigator.clipboard.writeText(cameraUrl.value);
  isLinkCopied.value = true;
}

async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await screen.value?.requestFullscreen();
  }
}
</script>

<template>
  <main ref="screen" class="viewer" :class="{ 'viewer--on-air': isShowingVideo }">
    <video
      v-show="isShowingVideo"
      ref="video"
      class="viewer__video"
      :class="{ 'viewer__video--mirrored': isMirrored }"
      :muted="isMuted"
      autoplay
      playsinline
      @dblclick="toggleFullscreen"
    ></video>

    <div v-if="isShowingVideo" class="viewer__bar">
      <p class="viewer__live" role="status">{{ STATUS_TEXT[status] }}</p>
      <button type="button" @click="isMuted = !isMuted">
        {{ isMuted ? 'Activar sonido' : 'Silenciar' }}
      </button>
      <button type="button" :aria-pressed="isMirrored" @click="isMirrored = !isMirrored">
        Voltear imagen
      </button>
      <button type="button" @click="toggleFullscreen">Pantalla completa</button>
    </div>

    <section v-else class="pairing">
      <!-- SVG generado aquí mismo por la librería de QR, sin datos de terceros. -->
      <div
        class="pairing__qr"
        role="img"
        aria-label="Código QR con el enlace para el móvil"
        v-html="qrSvg"
      ></div>
      <div class="pairing__text">
        <h1>Apunta con el móvil a este código</h1>
        <p>
          Abre el enlace y pulsa «Emitir». La imagen aparecerá en esta pantalla y no se graba en
          ningún sitio.
        </p>
        <p class="pairing__status" role="status">{{ STATUS_TEXT[status] }}</p>
        <div class="pairing__actions">
          <button type="button" @click="copyLink">
            {{ isLinkCopied ? 'Enlace copiado' : 'Copiar enlace' }}
          </button>
          <button type="button" class="pairing__renew" @click="renewLink">Cambiar código</button>
        </div>
      </div>
    </section>
  </main>
</template>
