<div align="center">
  <img src="public/assets/rokopay-logo.png" alt="RokoPay Logo" width="88" />
  <h1>RokoPay</h1>
  <p>
    <strong>Rockola digital en tiempo real para cafeterías, bares y eventos con pagos instantáneos CoDi (0% comisión)</strong>
  </p>
  <p>
    <a href="https://rokopay.onrender.com/"><strong>Abrir App (Cliente)</strong></a> ·
    <a href="https://rokopay.onrender.com/screen"><strong>Abrir Pantalla TV (/screen)</strong></a> ·
    <a href="https://hackatonmexico.com/"><strong>Hackatón México 2026</strong></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-20%2B-10B981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js" />
    <img src="https://img.shields.io/badge/WebSockets-Tiempo%20Real-FF5A1F?style=flat-square" alt="WebSockets" />
    <img src="https://img.shields.io/badge/Pagos-CoDi%20%C2%B7%20API%20Pey-0E0E0D?style=flat-square" alt="CoDi Pey API" />
    <img src="https://img.shields.io/badge/Equipo-AstralX-171715?style=flat-square" alt="AstralX" />
  </p>
</div>

---

## ¿Qué es RokoPay?

**RokoPay** convierte cualquier pantalla o televisión de un establecimiento en una **rockola interactiva conectada a CoDi** mediante la **API de Pey**. Los asistentes escanean el QR del lugar desde su mesa, eligen cualquier canción y pagan al instante sin comisiones; al confirmarse el pago por webhook, la canción entra automáticamente en vivo a la pantalla del local.

- **Cliente en su mesa (`/`):** Busca cualquier canción en YouTube (o pega un enlace de **YouTube, Spotify, Apple Music, SoundCloud, Deezer o Tidal**), elige turno **Normal (`$0.01 MXN`)** o **Prioridad VIP (`$0.05 MXN`)** y paga con **QR CoDi** o **Notificación Push a 10 dígitos** desde el mismo teléfono.
- **Pantalla del local (`/screen`):** Reproductor 16:9 a pantalla completa (`100vh`) con auto-avance, telemetría en vivo (`Recaudado` y `Canciones pagadas`), QR del local para nuevos clientes y cola de reproducción sincronizada por **WebSockets**.

---

## Capturas de Pantalla

### Vista Escritorio & Pantalla del Local (`/screen`)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Consola Cliente (PC · 2 Columnas)</strong><br/><br/>
      <img src="docs/screenshots/desktop-home.png" alt="RokoPay Desktop Home" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Pantalla TV En Vivo (Cola + Telemetría)</strong><br/><br/>
      <img src="docs/screenshots/screen-tv-active.png" alt="RokoPay TV Active" width="100%" />
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <strong>Pantalla TV Standby (Dot-Matrix · CoDi Listo)</strong><br/><br/>
      <img src="docs/screenshots/screen-tv-standby.png" alt="RokoPay TV Standby" width="82%" />
    </td>
  </tr>
</table>

### Vista Móvil & Pago Dual CoDi (QR + Push 10 Dígitos)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Catálogo / Buscador Móvil</strong><br/><br/>
      <img src="docs/screenshots/mobile-home.png" alt="RokoPay Mobile Home" width="280" />
    </td>
    <td width="50%" align="center">
      <strong>Modal CoDi (QR Banxico + Push 10 Dígitos)</strong><br/><br/>
      <img src="docs/screenshots/mobile-codi-modal.png" alt="RokoPay CoDi Modal" width="280" />
    </td>
  </tr>
</table>

---

## Características Principales

- **Pago Dual con CoDi (QR + Push):** Genera QRs reales de Banxico (`POST /codi/qr`) o envía notificaciones push a un celular de 10 dígitos (`POST /codi/pn`) para pagar sin necesidad de un segundo dispositivo.
- **Prioridad VIP Inteligente:** Los pedidos VIP (`$0.05 MXN`) se insertan automáticamente al frente de la cola normal (respetando el orden entre otros VIP).
- **Buscador Universal de Música:** Búsqueda real en YouTube sin API key con ranking musical (prioriza versiones oficiales sobre covers/karaoke) y resolución automática de enlaces de **Spotify, Apple Music, SoundCloud, Deezer y Tidal** al video oficial en YouTube.
- **Resiliencia en Producción:**
  - Verificación criptográfica de webhooks (`standardwebhooks`) e idempotencia doble (`webhook-id` + `transactionId`).
  - Recuperación automática de órdenes desde `metadata.externalMetadata` si el servidor se reinició antes de llegar el webhook.
  - Heartbeat WebSocket cada 30s, caché acotado con TTL, timeouts en `fetch` y bloqueo anti doble clic en el cliente.

---

## Arquitectura e Integración con Pey

```text
[Celular / PC Cliente (/)]
   │  1. Busca canción o pega link (YouTube / Spotify)
   │  2. POST /api/codi/qr  o  POST /api/codi/pn (10 dígitos)
   ▼
[Backend Node.js + Express] ──► [API de Pey (https://api.pey.mx)]
   ▲                                      │
   │  3. Webhook verificado (Standard Webhooks)
   │     POST /api/webhooks/pey
   │     (codi.qr.payment_received / codi.pn.payment_received)
   │
   └──► [WebSocket Broadcast] ──► [Pantalla TV (/screen)]
                                  (Toast + Cola VIP + Reproducción YouTube)
```

| Endpoint Pey | Uso en RokoPay |
| :--- | :--- |
| `POST /codi/qr` | Genera QR CoDi dinámico con `metadata` de la canción y solicitante |
| `POST /codi/pn` | Envía notificación push CoDi a 10 dígitos para pago en el mismo celular |
| `GET /transaction/codi/qr/:id` | Polling de respaldo conservador para órdenes QR |
| `GET /transaction/:id` | Polling de respaldo para órdenes Push Notification |
| `Webhook codi.qr.payment_received` | Confirma pago de QR en tiempo real y encola la canción |
| `Webhook codi.pn.payment_received` | Confirma pago Push en tiempo real y encola la canción |

---

## Estructura del Proyecto

```text
rokopay/
├── server.js              # Servidor Express, API REST, Webhooks Pey y WebSockets
├── src/
│   ├── pey.js             # Cliente Pey (QR, Push, polling, recuperación y Standard Webhooks)
│   ├── queue.js           # Gestión de cola VIP/Normal, deduplicación e historial
│   └── youtube.js         # Búsqueda real en YouTube, ranking musical y links externos
├── public/
│   ├── index.html         # Vista cliente (PC 2 columnas / Móvil) + Modal CoDi
│   ├── screen.html        # Pantalla pública 16:9 del local
│   ├── mobile.js          # Lógica cliente, historial localStorage, locks y WS
│   ├── screen.js          # YouTube IFrame API, watchdog auto-avance, cola y WS
│   ├── styles.css         # Sistema visual hi-fi / dot-matrix y animaciones
│   └── assets/            # Logo oficial RokoPay
├── docs/screenshots/      # Capturas de la aplicación
├── .env.example           # Plantilla de variables de entorno
└── package.json
```

---

## Instalación y Uso Local

1. **Clonar e instalar dependencias:**
   ```bash
   git clone https://github.com/firesul/rokopay.git
   cd rokopay
   npm install
   ```

2. **Configurar variables de entorno:**
   ```bash
   cp .env.example .env
   ```
   Edita `.env` con tus credenciales de [`portal.pey.mx`](https://portal.pey.mx):
   ```env
   PORT=3000
   PEY_API_KEY=sk_live_tu_api_key
   PEY_BANK_ACCOUNT_ID=
   PEY_WEBHOOK_SECRET=whsec_tu_secreto
   DEMO_MODE=true
   ```
   *(Con `DEMO_MODE=true` puedes simular pagos CoDi localmente sin gastar cuota de API; cambia a `DEMO_MODE=false` para cobros reales).*

3. **Ejecutar:**
   ```bash
   npm start
   ```
   - Cliente: `http://localhost:3000/`
   - Pantalla del local: `http://localhost:3000/screen`
