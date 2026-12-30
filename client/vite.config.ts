import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const SERVER_URL = 'http://localhost:3000';
const VIRTUAL_INTERFACE = /^(docker|br-|veth|virbr|tun|tap)/;

/** IP del ordenador en la red local, para que el QR no apunte a localhost. */
function findLanAddress(): string {
  const addresses = Object.entries(networkInterfaces())
    .filter(([name]) => !VIRTUAL_INTERFACE.test(name))
    .flatMap(([, entries]) => entries ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal);
  return addresses[0]?.address ?? 'localhost';
}

export default defineConfig({
  // El navegador solo da acceso a la cámara por HTTPS; en desarrollo se usa
  // un certificado autofirmado.
  plugins: [vue(), basicSsl()],
  define: {
    __LAN_ADDRESS__: JSON.stringify(findLanAddress()),
  },
  build: {
    rollupOptions: {
      input: {
        viewer: resolve(import.meta.dirname, 'index.html'),
        camera: resolve(import.meta.dirname, 'camera.html'),
      },
    },
  },
  server: {
    host: true,
    proxy: {
      '/ws': { target: SERVER_URL, ws: true },
    },
  },
});
