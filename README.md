# Cámara remota

Usa el móvil como cámara y mira la imagen en directo en el ordenador, sin instalar nada.

1. Abre la aplicación en el ordenador: muestra un código QR.
2. Escanéalo con el móvil y pulsa **Emitir**.

El enlace lleva un código aleatorio que funciona como contraseña: quien lo tenga puede entrar en
la sala. **Cambiar código** genera otro. Cada sala admite una cámara y un visor.

## Cómo funciona

El vídeo viaja por **WebRTC**, cifrado y directo del móvil al ordenador. El servidor solo sirve las
páginas y pone en contacto a los dos por WebSocket (`/ws`).

- `shared/`: mensajes del protocolo y formato del código de sala.
- `server/`: Express + ws. `SignalingGateway` empareja y reenvía la negociación.
- `client/`: Vue + Vite. `/` es el visor (`Reception`) y `/camera.html` la cámara (`Broadcast`).

## Desarrollo

```bash
pnpm install
pnpm dev      # servidor en :3000 y cliente en https://localhost:5173
pnpm test
pnpm build
```

El móvil debe estar en la misma red y aceptar el aviso del certificado autofirmado, porque los
navegadores solo dan acceso a la cámara por HTTPS.

## Despliegue en Fly.io

```bash
fly apps create camara-remota-movil   # si está cogido, cambia el nombre también en fly.toml
fly deploy --ha=false                 # una sola máquina: las salas viven en memoria
```

## Redes distintas (TURN)

En la misma wifi la conexión directa suele funcionar. Con el móvil en datos o redes de empresa puede
no haber camino directo, y hace falta un servidor TURN que retransmita el vídeo:

```bash
fly secrets set ICE_SERVERS='[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:HOST:3478","username":"USUARIO","credential":"CLAVE"}]'
```

Esas credenciales llegan al navegador de cualquiera que abra la aplicación: usa unas con límite de
consumo.
