<div align="center">
  <img src="public/assets/rokopay-logo.png" alt="RokoPay Logo" width="88" />
  <h1>RokoPay</h1>
  <p>
    <strong>Rockola digital SaaS multi-sala en tiempo real con cobros CoDi (0% comisión) y facturas que se concilian solas</strong>
  </p>
  <p>
    <a href="https://rokopay.onrender.com/"><strong>Landing 3D (/)</strong></a> ·
    <a href="https://rokopay.onrender.com/s/astralx"><strong>Sala en Vivo (/s/astralx)</strong></a> ·
    <a href="https://rokopay.onrender.com/screen"><strong>Pantalla TV (/screen)</strong></a> ·
    <a href="https://rokopay.onrender.com/crear"><strong>Crear Sala (/crear)</strong></a> ·
    <a href="https://rokopay.onrender.com/admin"><strong>Panel Dueño (/admin)</strong></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-20%2B-10B981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js" />
    <img src="https://img.shields.io/badge/PostgreSQL-Neon-00E599?style=flat-square&logo=postgresql&logoColor=0A0A0C" alt="Neon PostgreSQL" />
    <img src="https://img.shields.io/badge/WebSockets-Multi--Sala-FF5A1F?style=flat-square" alt="WebSockets" />
    <img src="https://img.shields.io/badge/Pagos-CoDi%20%C2%B7%20API%20Pey-0E0E0D?style=flat-square" alt="CoDi Pey API" />
    <img src="https://img.shields.io/badge/3D-Three.js%20%2B%20Sculta%20GLB%20%2B%20GSAP-171715?style=flat-square" alt="Three.js Sculta GSAP" />
  </p>
</div>

---

## ¿Qué es RokoPay?

**RokoPay** convierte la pantalla de cualquier **bar, cafetería, restaurante, gimnasio o evento** en una **rockola digital interactiva** conectada a **CoDi (Banco de México)** mediante la **API de Pey**, con persistencia real en **Neon PostgreSQL**.

Cada negocio crea su propia sala independiente (`/s/<slug>`) en segundos: sus clientes escanean el QR en pantalla, buscan cualquier canción de YouTube (o pegan enlaces de Spotify, YouTube, Apple Music, SoundCloud, Deezer o Tidal), pagan con **QR CoDi** o **Notificación Push a 10 dígitos** con **0% de comisión**, la canción suena automáticamente en la televisión y el pago queda **conciliado automáticamente con folio fiscal, IVA desglosado y exportación CSV**.

---

## Capturas de Pantalla

### Landing Page Interactiva 3D (`/`) & Panel del Dueño (`/admin`)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Landing Page 3D (Sculta GLB + Three.js + GSAP)</strong><br/><br/>
      <img src="docs/screenshots/landing-hero.png" alt="RokoPay Landing Hero 3D" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Panel del Dueño (KPIs + Facturas Auto-Conciliadas)</strong><br/><br/>
      <img src="docs/screenshots/admin-dashboard.png" alt="RokoPay Admin Dashboard" width="100%" />
    </td>
  </tr>
</table>

### Consola Cliente (`/s/:slug`) & Pantalla TV del Local (`/screen`)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Consola Cliente (PC · 2 Columnas + Dots Reactivos)</strong><br/><br/>
      <img src="docs/screenshots/desktop-home.png" alt="RokoPay Desktop Home" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Pantalla TV 16:9 (Reproductor + QR + Cola VIP)</strong><br/><br/>
      <img src="docs/screenshots/screen-tv-active.png" alt="RokoPay TV Screen" width="100%" />
    </td>
  </tr>
</table>

### Vista Móvil PWA & Pago Dual CoDi (QR + Push 10 Dígitos)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Vista Móvil (Buscador + Normal / VIP)</strong><br/><br/>
      <img src="docs/screenshots/mobile-home.png" alt="RokoPay Mobile Home" width="280" />
    </td>
    <td width="50%" align="center">
      <strong>Modal CoDi (QR Banxico + Push 10 Dígitos)</strong><br/><br/>
      <img src="docs/screenshots/mobile-codi-modal.png" alt="RokoPay CoDi Modal" width="280" />
    </td>
  </tr>
</table>

---

## Funcionalidades Principales

- **Multi-Salas SaaS (`/crear` → `/s/:slug`, `/s/:slug/screen`, `/s/:slug/admin`):** Cada establecimiento tiene su propia cola de reproducción, reproductor TV, precios Normal/VIP, historial en Neon y paleta visual totalmente aislados.
- **Pago Dual CoDi sin Comisiones (API Pey):**
  - **QR CoDi (`POST /codi/qr`)** para escanear desde cualquier app bancaria en México.
  - **Notificación Push a 10 dígitos (`POST /codi/pn`)** para pagar directamente desde el mismo teléfono donde se pide la canción.
- **Facturas que se Concilian Solas (Idea Hackatón México):**
  - Al recibirse el webhook firmado de Pey, el servidor genera automáticamente un **folio fiscal (`RP-YYYYMMDD-XXXXXX`)**, marca la orden como **`CONCILIADA`** en Neon PostgreSQL y calcula **Subtotal + IVA (16%)**.
  - Desde `/admin`, el dueño puede capturar RFC / Razón Social, abrir el **comprobante imprimible / PDF** y descargar el **corte conciliado en `.csv`**.
- **Estudio Visual en Vivo (Tecla `E`):** Al presionar **`E`** (o el botón `Estilo`) en cualquier sala, el dueño cambia entre **8 paletas** o colores propios y fondo de *dots* reactivo; al guardar con su PIN, se guarda en Neon y se actualiza al instante por WebSocket en la TV y todos los celulares de la sala.
- **Seguridad Reforzada:**
  - **Sesión única de administrador por sala:** Al abrir `/admin` en un nuevo dispositivo, la sesión anterior se revoca al instante por WebSocket.
  - **Protección anti-fuerza bruta en PIN:** Comparación en tiempo constante (`timingSafeEqual`), retraso anti-script y bloqueo automático de 15 min (`HTTP 429`) tras 5 intentos fallidos.
  - **Rate-limit de creación de salas:** Máximo 3 salas/hora y 8 cada 24h por IP (`HTTP 429`).
  - **Webhooks seguros e idempotentes:** Verificación criptográfica `standardwebhooks` + deduplicación doble (`webhook-id` + `transactionId`) + recuperación automática de sala desde `externalMetadata`.
- **Landing Page Interactiva (`/`):** Modelos 3D `.glb` generados con **Sculta**, renderizados con **Three.js (WebGL)** y transición *glitch* de notas musicales multicolor, animaciones **GSAP 3.12.5 + ScrollTrigger**, navegación magnética y vista previa aislada de temas.

---

## Arquitectura del Sistema

```text
[Landing 3D (/)]   [Cliente PWA (/s/:slug)]   [Pantalla TV (/s/:slug/screen)]   [Panel Dueño (/s/:slug/admin)]
                          │                                ▲                                 ▲
                          │ 1. Busca canción / link        │ 5. Broadcast WS por sala        │ 6. KPIs, Facturas
                          │ 2. POST /api/codi/qr o /pn     │    (cola, canción, tema E)      │    auto-conciliadas & CSV
                          ▼                                │                                 │
              ┌────────────────────────────────────────────┴─────────────────────────────────┘
              │                 [Backend Node.js + Express + ws (RoomManager)]
              │  • Aislamiento estricto por room_slug      • Sesión única admin + Rate-limits
              │  • Verificación HMAC (standardwebhooks)    • Conciliación automática (folio + IVA)
              └───────────────┬──────────────────────────────────────────┬───────────────────────
                              │ 3. Cobro CoDi QR / Push                  │ 4. Persistencia SQL
                              ▼                                          ▼
                   [API de Pey (api.pey.mx)]                  [Neon PostgreSQL (SSL)]
                   Webhook: codi.*.payment_received           Tablas: rooms (JSONB theme)
                                                                      orders (folio, reconciled, RFC)
```

| Endpoint / Integración | Función |
| :--- | :--- |
| `POST /api/rooms` | Crea sala multi-tenant en Neon (rate-limit 3/hora por IP) |
| `POST /api/rooms/:slug/admin/login` | Login con PIN (anti-fuerza bruta 5 intentos) y token de sesión única |
| `POST /api/rooms/:slug/theme` | Guarda paleta/fondo de *dots* en Neon y sincroniza la sala vía WS |
| `POST /api/codi/qr` & `/api/codi/pn` | Genera cobro CoDi QR o notificación Push a 10 dígitos vía Pey |
| `POST /api/webhooks/pey` | Verifica firma criptográfica, encola en la sala correcta y concilia factura |
| `GET /api/rooms/:slug/invoices/csv` | Descarga el corte conciliado en CSV (Folio, Subtotal, IVA 16%, Total, Ref CoDi) |
| `POST /api/rooms/:slug/invoices/:id/fiscal` | Guarda RFC y Razón Social en el comprobante auto-conciliado |

---

## Stack Tecnológico

- **Backend & Tiempo Real:** Node.js 20+, Express, `ws` (WebSockets segmentados por sala), `pg` (PostgreSQL).
- **Base de Datos:** **Neon PostgreSQL** serverless (`schema.sql` con migraciones idempotentes).
- **Pagos:** **API de Pey** (CoDi QR + CoDi Push Notification + `standardwebhooks`).
- **Frontend & Visuales:** HTML5, CSS3 (variables dinámicas + `Zen Dots`, `Plus Jakarta Sans`, `JetBrains Mono`, `Silkscreen`), Canvas 2D dot-matrix reactivo, **Three.js (`GLTFLoader`)**, modelos `.glb` creados con **Sculta-3D**, **GSAP 3.12.5 + ScrollTrigger**, YouTube IFrame API y manifiesto PWA.

---

## Estructura del Proyecto

```text
rokopay/
├── server.js                 # Express, rutas multi-sala, seguridad, webhooks Pey y WebSockets
├── schema.sql                # Esquema PostgreSQL (Neon): rooms (theme JSONB) y orders (facturas conciliadas)
├── neon.ts                   # Configuración de enlace con Neon
├── src/
│   ├── db.js                 # Pool PostgreSQL Neon, salas, pagos y conciliación automática de facturas
│   ├── pey.js                # Cliente Pey (QR, Push, polling, recuperación por sala y Standard Webhooks)
│   ├── queue.js              # RoomManager multi-sala, cola VIP/Normal, temas y deduplicación
│   └── youtube.js            # Búsqueda real en YouTube, ranking musical y enlaces externos
├── public/
│   ├── landing.html/css/js   # Landing Page 3D (Three.js + Sculta GLB + glitch musical + GSAP)
│   ├── index.html & mobile.js# Consola cliente móvil/PC, buscador, historial y modal CoDi
│   ├── screen.html & screen.js# Pantalla TV 16:9, YouTube IFrame API, watchdog y QR dinámico
│   ├── crear.html            # Creador de nuevas salas SaaS (Normal y VIP desde $0.01 MXN)
│   ├── admin.html            # Panel del dueño: sesión única, KPIs, facturas auto-conciliadas y CSV
│   ├── theme-engine.js       # Motor de dots reactivos y Estudio Visual sincronizado (Tecla E)
│   ├── styles.css            # Sistema visual unificado, logo animado con vinil y tipografía Silkscreen
│   ├── manifest.json         # Manifiesto PWA instalable
│   ├── models/*.glb          # 5 modelos 3D watertight generados con Sculta-3D
│   └── assets/               # Logo oficial y capturas showcase
└── docs/screenshots/         # Capturas actualizadas de la aplicación
```

---

## Instalación y Uso Local

1. **Instala dependencias:**
   ```bash
   npm install
   ```
2. **Configura variables de entorno:**
   Crea un archivo `.env` basado en `.env.example`:
   ```env
   PORT=3000
   DEMO_MODE=false
   DATABASE_URL=postgresql://usuario:password@host/neondb?sslmode=require
   PEY_API_KEY=tu_api_key_de_pey
   PEY_WEBHOOK_SECRET=whsec_tu_secreto_de_webhook
   ```
   *(Con `DEMO_MODE=true` puedes probar todo el flujo con pagos simulados sin consumir tu cuota de Pey.)*
3. **Inicia el servidor:**
   ```bash
   npm start
   ```
   - Landing Page: `http://localhost:3000/`
   - Sala principal (cliente): `http://localhost:3000/s/astralx`
   - Pantalla TV: `http://localhost:3000/screen`
   - Crear nueva sala: `http://localhost:3000/crear`
   - Panel del dueño: `http://localhost:3000/admin` *(PIN inicial de `astralx`: `1234`)*

---

## Despliegue en Producción

Desplegado en **Render** con base de datos **Neon PostgreSQL**:
- Build Command: `npm install`
- Start Command: `npm start`
- Variables en Render → Environment: `DATABASE_URL`, `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `DEMO_MODE=false`.
- Webhook en Pey Dashboard: `https://rokopay.onrender.com/api/webhooks/pey` (eventos `codi.qr.payment_received` y `codi.pn.payment_received`).
