<div align="center">
  <img src="public/assets/rokopay-logo.png" alt="RokoPay Logo" width="88" />
  <h1>RokoPay</h1>
  <p>
    <strong>Rockola digital SaaS multi-sala en tiempo real con cobros CoDi (0% comisión) y facturas que se concilian solas</strong>
  </p>
  <p>
    <a href="https://rokopay.firesul.tech/"><strong>Landing 3D (/)</strong></a> ·
    <a href="https://rokopay.firesul.tech/s/astralx"><strong>Sala en Vivo (/s/astralx)</strong></a> ·
    <a href="https://rokopay.firesul.tech/screen"><strong>Pantalla TV (/screen)</strong></a> ·
    <a href="https://rokopay.firesul.tech/crear"><strong>Crear Sala (/crear)</strong></a> ·
    <a href="https://rokopay.firesul.tech/admin"><strong>Panel Dueño (/admin)</strong></a>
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

## Demos en Vivo

### Landing 3D Interactiva (`/`) & Panel del Dueño (`/admin`)
<table>
  <tr>
    <td width="50%" align="center">
      <strong>Landing Page 3D (Sculta GLB + Three.js + GSAP)</strong><br/><br/>
      <img src="docs/demos/landing-3d.gif" alt="RokoPay Landing 3D en movimiento" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>Panel Dueño (KPIs + Facturas Auto-Conciliadas + CSV)</strong><br/><br/>
      <img src="docs/demos/admin-invoices-csv.gif" alt="RokoPay Panel Admin y CSV en vivo" width="100%" />
    </td>
  </tr>
</table>

### Pantalla TV (`/screen`) & Pago Real en Celular (`/s/:slug`)
<table>
  <tr>
    <td width="64%" align="center">
      <strong>Pantalla TV 16:9 (Webhook CoDi en vivo + Reproducción automática)</strong><br/><br/>
      <img src="docs/demos/screen-tv-live.gif" alt="RokoPay Pantalla TV recibiendo pago CoDi" width="100%" />
    </td>
    <td width="36%" align="center">
      <strong>Flujo Móvil Real (Búsqueda + CoDi Push + Confirmación)</strong><br/><br/>
      <img src="docs/demos/mobile-codi-flow.gif" alt="RokoPay flujo móvil real CoDi" width="240" />
    </td>
  </tr>
</table>

---

## Funcionalidades Principales

- **Multi-Salas SaaS (`/crear`, `/salas` → `/s/:slug`, `/s/:slug/screen`, `/s/:slug/admin`):** Cada establecimiento tiene su propia cola de reproducción, reproductor TV, precios Normal/VIP, historial en Neon y paleta visual totalmente aislados (con vista `/salas` optimizada para móvil y tablet).
- **Pago Dual CoDi sin Comisiones (API Pey):**
  - **QR CoDi (`POST /codi/qr`)** para escanear desde cualquier app bancaria en México.
  - **Notificación Push a 10 dígitos (`POST /codi/pn`)** para pagar directamente desde el mismo teléfono donde se pide la canción.
- **Facturas que se Concilian Solas (Idea Hackatón México):**
  - Al recibirse el webhook firmado de Pey, el servidor genera automáticamente un **folio fiscal (`RP-YYYYMMDD-XXXXXX`)**, marca la orden como **`CONCILIADA`** en Neon PostgreSQL y calcula **Subtotal + IVA (16%)**.
  - Desde `/admin`, el dueño puede capturar RFC / Razón Social, abrir el **comprobante imprimible / PDF** y descargar el **corte conciliado en `.csv`**.
- **Estudio Visual en Vivo (Tecla `E`) + Marca de Agua en TV:** Al presionar **`E`** (o el botón `Estilo`) en cualquier sala, el dueño cambia entre **8 paletas** o colores propios, fondos interactivos (*dots* reactivos, **notas musicales**, **vinilos giratorios al clic**, matriz con pulso) y configura la **marca de agua en Pantalla TV** (nombre del local/dueño por defecto, **logo propio sin fondo** o desactivada). Al guardar con su PIN, se persiste en Neon y se sincroniza al instante por WebSocket en la TV y todos los celulares.
- **Seguridad Reforzada:**
  - **Doble PIN por sala (Usuarios + Administrador):** Al crear la sala, el dueño define un **PIN de Administrador** y un **PIN opcional de Usuarios** para entrar a pedir canciones sin dar acceso a controles ni al panel.
  - **Bloqueo de reproducción en Pantalla TV:** El reproductor de `/screen` impide que clientes pausen o adelanten canciones; solo el dueño desbloquea pausa, adelanto o salto manual (`Siguiente`) con su PIN de Administrador.
  - **Sesión única de administrador por sala:** Al abrir `/admin` en un nuevo dispositivo, la sesión anterior se revoca al instante por WebSocket.
  - **Protección anti-fuerza bruta en PIN:** Comparación en tiempo constante (`timingSafeEqual`), retraso anti-script y bloqueo automático de 15 min (`HTTP 429`) tras 5 intentos fallidos.
  - **Validación binaria de archivos (*magic bytes*):** Al subir un logo personalizado para la marca de agua, tanto el navegador como el servidor verifican la firma binaria real de imágenes (PNG, JPEG, WebP) para bloquear archivos renombrados o maliciosos.
  - **Rate-limit de creación de salas:** Máximo 3 salas/hora y 8 cada 24h por IP (`HTTP 429`).
  - **Webhooks seguros e idempotentes:** Verificación criptográfica `standardwebhooks` + deduplicación doble (`webhook-id` + `transactionId`) + recuperación automática de sala desde `externalMetadata`.
- **Landing Page Interactiva (`/`) & Transiciones:** Modelos 3D `.glb` generados con **Sculta**, renderizados con **Three.js (WebGL)** y transición *glitch* de notas musicales multicolor, animaciones **GSAP 3.12.5 + ScrollTrigger**, transición animada **`RokoPay × CoDi`** entre vistas y vista previa aislada de temas.

---

## Arquitectura del Sistema

```mermaid
flowchart TB
  subgraph Clientes["Clientes en Tiempo Real (Navegador / PWA)"]
    direction LR
    L["Landing 3D<br/>/ (Three.js + GSAP)"]
    M["Consola Cliente<br/>/s/:slug"]
    TV["Pantalla TV 16:9<br/>/s/:slug/screen"]
    AD["Panel Dueño<br/>/s/:slug/admin"]
  end

  subgraph Backend["Backend Node.js + Express + WebSockets"]
    API["REST API + Seguridad<br/>Rate-limits · PIN timingSafeEqual<br/>Sesión única · Magic Bytes"]
    RM["RoomManager Multi-Sala<br/>Cola Normal/VIP · Watchdog<br/>Broadcast WS aislado por slug"]
    WH["Webhook Verifier<br/>standardwebhooks HMAC<br/>Deduplicación + Conciliación"]
  end

  subgraph Externos["Servicios Externos y Persistencia"]
    direction LR
    PEY["API de Pey · CoDi Banxico<br/>QR + Push 10 dígitos"]
    YT["YouTube Search & IFrame<br/>Links directos / Spotify"]
    DB[("Neon PostgreSQL (SSL)<br/>rooms (JSONB theme)<br/>orders (folio, IVA, RFC)")]
  end

  M -- "1. Busca canción / enlace" --> API
  API --> YT
  M -- "2. POST /api/codi/qr o /pn" --> API
  API -- "3. Crea cobro CoDi (0% comisión)" --> PEY
  PEY -. "4. Webhook firmado<br/>payment_received" .-> WH
  WH -- "5. Guarda folio + IVA 16%<br/>(CONCILIADA)" --> DB
  WH -- "6. Encola canción en sala" --> RM
  RM == "7. WebSocket en vivo<br/>(cola, video, tema E, logo)" ==> TV
  RM == "Sincronía en vivo" ==> M
  RM == "KPIs + Facturas + CSV" ==> AD
  API <--> DB
```

### Flujo de Pago CoDi y Conciliación Automática

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente (/s/:slug)
  participant S as Backend RokoPay
  participant P as API Pey (CoDi)
  participant DB as Neon PostgreSQL
  participant TV as Pantalla TV (/screen)

  C->>S: Pide canción (Normal o VIP) + QR / Push 10 dígitos
  S->>P: POST /codi/qr o /codi/pn (externalMetadata: slug)
  P-->>C: QR Banxico o Notificación Push bancaria
  C->>P: Aprueba pago en app bancaria ($0 comisión)
  P->>S: POST /api/webhooks/pey (firma standardwebhooks)
  S->>DB: Registra orden CONCILIADA + folio RP-YYYYMMDD-XXXXXX + IVA 16%
  S-->>TV: WebSocket broadcast -> reproduce canción automáticamente
  S-->>C: WebSocket broadcast -> "Pago CoDi confirmado"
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
│   ├── theme-engine.js       # Motor visual (dots/notas/vinilos), Estudio Visual (Tecla E) y marca de agua/logo
│   ├── transitions.js        # Transición animada RokoPay × CoDi entre vistas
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
- Webhook en Pey Dashboard: `https://rokopay.firesul.tech/api/webhooks/pey` (eventos `codi.qr.payment_received` y `codi.pn.payment_received`).
