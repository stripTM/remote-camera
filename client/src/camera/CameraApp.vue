<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { readRoomCode } from '../shared/roomCode';
import { Broadcast, type BroadcastStatus } from './Broadcast';

type Facing = 'environment' | 'user';

const STATUS_TEXT: Record<BroadcastStatus, string> = {
  connecting: 'Conectando…',
  'waiting-viewer': 'Esperando a que se abra el visor en el ordenador',
  live: 'En directo',
  unreachable:
    'No hay camino directo hasta el ordenador. Conecta los dos a la misma wifi; se reintenta solo.',
  replaced: 'Otro móvil está emitiendo con este mismo código.',
};

const roomCode = readRoomCode();
const status = ref<BroadcastStatus | null>(null);
const facing = ref<Facing>('environment');
const videoTrack = shallowRef<MediaStreamTrack | null>(null);
const audioTrack = shallowRef<MediaStreamTrack | null>(null);
const isBusy = ref(false);
const errorText = ref('');
const preview = useTemplateRef<HTMLVideoElement>('preview');
let broadcast: Broadcast | null = null;
let wakeLock: WakeLockSentinel | null = null;

const isBroadcasting = computed(() => status.value !== null);

watch([videoTrack, preview], () => {
  if (preview.value) {
    preview.value.srcObject = videoTrack.value && new MediaStream([videoTrack.value]);
  }
});

onMounted(() => document.addEventListener('visibilitychange', resumeAfterBackground));

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', resumeAfterBackground);
  stopBroadcast();
});

/** Evita acciones solapadas y traduce los fallos de cámara o micrófono. */
async function attempt(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) {
    return;
  }
  isBusy.value = true;
  errorText.value = '';
  try {
    await action();
  } catch (error) {
    console.error(error);
    errorText.value = describeMediaError(error);
  } finally {
    isBusy.value = false;
  }
}

function describeMediaError(error: unknown): string {
  if (!navigator.mediaDevices) {
    return 'El navegador solo da acceso a la cámara en páginas HTTPS.';
  }
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') {
    return 'Falta el permiso. Actívalo en los ajustes del navegador para esta página y vuelve a intentarlo.';
  }
  if (name === 'NotReadableError') {
    return 'Otra aplicación está usando la cámara o el micrófono. Ciérrala y vuelve a intentarlo.';
  }
  return 'No se ha podido abrir la cámara o el micrófono. Vuelve a intentarlo.';
}

async function openCamera(desiredFacing: Facing): Promise<MediaStreamTrack> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: desiredFacing,
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
  });
  return stream.getVideoTracks()[0];
}

/** Muchos móviles no permiten dos cámaras a la vez: primero se suelta la actual. */
async function useCamera(desiredFacing: Facing): Promise<void> {
  videoTrack.value?.stop();
  videoTrack.value = await openCamera(desiredFacing);
  facing.value = desiredFacing;
  await broadcast?.setVideoTrack(videoTrack.value);
}

async function startBroadcast(): Promise<void> {
  await useCamera(facing.value);
  broadcast = new Broadcast(
    roomCode!,
    videoTrack.value!,
    audioTrack.value,
    (newStatus) => (status.value = newStatus),
  );
  await keepScreenOn();
}

function stopBroadcast(): void {
  broadcast?.stop();
  broadcast = null;
  videoTrack.value?.stop();
  videoTrack.value = null;
  audioTrack.value?.stop();
  audioTrack.value = null;
  status.value = null;
  void wakeLock?.release();
  wakeLock = null;
}

async function switchCamera(): Promise<void> {
  const previousFacing = facing.value;
  try {
    await useCamera(previousFacing === 'environment' ? 'user' : 'environment');
  } catch (error) {
    await useCamera(previousFacing);
    throw error;
  }
}

async function toggleMicrophone(): Promise<void> {
  if (audioTrack.value) {
    audioTrack.value.stop();
    audioTrack.value = null;
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioTrack.value = stream.getAudioTracks()[0];
  }
  await broadcast?.setAudioTrack(audioTrack.value);
}

/** Si la pantalla se apaga, el móvil deja de capturar. */
async function keepScreenOn(): Promise<void> {
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // No disponible o batería baja: se emite igual, con el apagado normal.
  }
}

async function resumeAfterBackground(): Promise<void> {
  if (document.visibilityState !== 'visible' || !isBroadcasting.value) {
    return;
  }
  await keepScreenOn();
  if (videoTrack.value?.readyState === 'ended') {
    await attempt(() => useCamera(facing.value));
  }
}
</script>

<template>
  <main v-if="!roomCode" class="camera camera--idle">
    <h1>Falta el código del visor</h1>
    <p>Abre esta aplicación en el ordenador y escanea con el móvil el QR que aparece.</p>
  </main>

  <main
    v-else
    class="camera"
    :class="{ 'camera--idle': !isBroadcasting, 'camera--on-air': status === 'live' }"
  >
    <template v-if="isBroadcasting">
      <video
        ref="preview"
        class="camera__preview"
        :class="{ 'camera__preview--mirrored': facing === 'user' }"
        autoplay
        muted
        playsinline
      ></video>
      <p class="camera__status" role="status">{{ STATUS_TEXT[status!] }}</p>
      <div class="camera__controls">
        <p v-if="errorText" class="camera__error" role="alert">{{ errorText }}</p>
        <button type="button" :disabled="isBusy" @click="attempt(switchCamera)">
          Cambiar cámara
        </button>
        <button type="button" :disabled="isBusy" @click="attempt(toggleMicrophone)">
          {{ audioTrack ? 'Apagar micro' : 'Encender micro' }}
        </button>
        <button type="button" class="camera__stop" :disabled="isBusy" @click="stopBroadcast">
          Dejar de emitir
        </button>
      </div>
    </template>

    <template v-else>
      <h1>Este móvil será la cámara</h1>
      <p>La imagen se verá en el ordenador que te ha mostrado el código. El micro empieza apagado.</p>
      <p v-if="errorText" class="camera__error" role="alert">{{ errorText }}</p>
      <button
        type="button"
        class="camera__start"
        :disabled="isBusy"
        @click="attempt(startBroadcast)"
      >
        {{ isBusy ? 'Abriendo la cámara…' : 'Emitir' }}
      </button>
    </template>
  </main>
</template>
