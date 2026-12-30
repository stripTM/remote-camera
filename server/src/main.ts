import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { readIceServers } from './readIceServers.js';
import { SignalingGateway } from './SignalingGateway.js';

const PORT = Number(process.env.PORT ?? 3000);
const CLIENT_BUILD = fileURLToPath(new URL('../../client/dist', import.meta.url));

const app = express();
app.disable('x-powered-by');
// En desarrollo la carpeta puede no existir: las páginas las sirve Vite.
app.use(express.static(CLIENT_BUILD));

const httpServer = createServer(app);
new SignalingGateway(httpServer, { iceServers: readIceServers(process.env.ICE_SERVERS) });
httpServer.listen(PORT, () => {
  console.log(`Servidor en http://localhost:${PORT} (WebSocket en /ws)`);
});
