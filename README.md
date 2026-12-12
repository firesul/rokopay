# RokoPay — Rockola Digital en Tiempo Real con CoDi (Hackatón México 2026)

- **Equipo:** AstralX
- **Demo en producción:** [https://rokopay.onrender.com/](https://rokopay.onrender.com/)
- **Pantalla del local (TV 16:9):** [https://rokopay.onrender.com/screen](https://rokopay.onrender.com/screen)
- **Hackatón:** Hackatón México (`pey.build` — CoDi + API de Pey)

---

## ¿Qué resuelve RokoPay?
**RokoPay** convierte cualquier pantalla o TV de una cafetería, bar o evento en una **rockola digital en tiempo real** conectada directamente a pagos **CoDi (0% comisión)** mediante la **API de Pey**.

**Ciclo completo:**
1. **Cobro:** El cliente escanea el QR del local desde su mesa, busca cualquier canción (o pega un link de YouTube, Spotify, Apple Music, SoundCloud o Deezer) y elige **Normal ($0.01 MXN)** o **Prioridad VIP ($0.05 MXN)**.
2. **Pago dual con CoDi:** Puede pagar escaneando el **QR CoDi (`POST /codi/qr`)** o ingresando su **celular a 10 dígitos (`POST /codi/pn`)** para recibir una **Notificación Push CoDi** directa en su mismo teléfono.
3. **Acción automática en vivo:** Al confirmarse el pago vía **Webhook** (`codi.qr.payment_received` / `codi.pn.payment_received` verificado con `standardwebhooks` e idempotencia por `webhook-id` y `transactionId`), el servidor agrega la canción a la cola (saltando al frente si es VIP) y actualiza la pantalla `/screen` al instante por **WebSockets**.

---

## Integración con la API de Pey (`https://api.pey.mx`)
- `POST /codi/qr` — Genera el QR CoDi Banxico dinámico con `metadata` de la canción y solicitante.
- `POST /codi/pn` — Envía notificación push CoDi a 10 dígitos para pagar desde el mismo celular.
- `GET /transaction/codi/qr/:id` y `GET /transaction/:id` — Polling de respaldo conservador.
- `POST /api/webhooks/pey` — Recibe eventos `codi.qr.payment_received` y `codi.pn.payment_received`, verifica firma `Standard Webhooks` (`whsec_...`) y reconstruye metadatos si el servidor se reinició.

---

## Stack Tecnológico
- **Backend:** Node.js, Express 5, `ws` (WebSockets con heartbeat), `standardwebhooks`, `qrcode`, `dotenv`
- **Frontend:** HTML5, CSS3, JavaScript vanilla (`public/index.html`, `public/screen.html`, `public/mobile.js`, `public/screen.js`, `public/styles.css`)
- **Música:** Buscador real de YouTube (`src/youtube.js`) con ranking musical y resolución de enlaces de plataformas externas + `YouTube IFrame Player API` con auto-avance en `/screen`
- **Despliegue:** Render (`https://rokopay.onrender.com/`)

---

## Instalación y Variables de Entorno (Local)
```bash
npm install
cp .env.example .env
# Configurar PEY_API_KEY, PEY_WEBHOOK_SECRET y DEMO_MODE=false (o true para pruebas locales)
npm start
```
