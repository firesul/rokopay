# Guía Técnica de Integración — API de Pey (CoDi) para RokoPay

> Documentación verificada desde `https://docs.pey.mx` (versión API `2026-10-20`).

---

## 1. Configuración de Cuenta y API Key (`portal.pey.mx`)
1. Crear perfil en `portal.pey.mx`.
2. Ir a **Finanzas** (`portal.pey.mx/finance`) y registrar una cuenta de pago tipo **`codi`**.
   - *Nota:* El registro de una cuenta bancaria propia ante Banxico tarda **5 días hábiles**.
   - **Cuenta de prueba ya activa (para probar hoy mismo sin esperar):**
     - **CLABE:** `012180015826225713`
     - **Nombre:** `Ramón Orraca Lascurain`
     - *Importante:* No hay ambiente Sandbox separado; se prueba directo en producción con montos mínimos como **`$0.01 MXN`** (los pagos a la cuenta de prueba no son reembolsables).
3. Ir a **Desarrollador** (`portal.pey.mx/developers`) → **Crear API Key** → vincularla a la cuenta `codi`.

---

## 2. Autenticación y Base URL
- **Base URL:** `https://api.pey.mx`
- **Header obligatorio:**
  ```http
  Authorization: Bearer <PEY_API_KEY>
  Content-Type: application/json
  ```

---

## 3. Endpoints Clave para RokoPay

### A. Crear QR CoDi (`POST /codi/qr`)
Genera un código QR CoDi para cobrar por una canción.
- **URL:** `POST https://api.pey.mx/codi/qr`
- **Body (JSON):**
  ```json
  {
    "amount": 0.01,
    "concept": "RokoPay - Cancion",
    "expiration": 360,
    "numRef": "0",
    "generateImage": true,
    "bankAccountId": "<ULID_CUENTA_ACTIVA>",
    "metadata": {
      "songId": "123",
      "title": "Nombre de la cancion",
      "room": "astralx"
    }
  }
  ```
  - `amount`: número `>= 0` en MXN (`0` permite que el usuario ingrese el monto).
  - `concept`: opcional, máx. 40 caracteres.
  - `expiration`: segundos (`0` = sin expiración, o `>= 360`).
  - `generateImage`: `true` devuelve `qrImage` en base64 PNG lista para mostrar en pantalla.
- **Respuesta (`201`):**
  ```json
  {
    "id": "<BANXICO_IDC>",
    "qrString": "...",
    "qrImage": "data:image/png;base64,..."
  }
  ```

### B. Consultar Estado / Transacciones de un QR (`GET /transaction/codi/qr/:id`)
- **URL:** `GET https://api.pey.mx/transaction/codi/qr/:id` (donde `:id` es el Banxico IDC devuelto al crear el QR).
- Útil como respaldo (*polling*) si el webhook aún no llega.

### C. Consultar una Transacción Individual (`GET /transaction/:id`)
- **URL:** `GET https://api.pey.mx/transaction/:id` (ULID de transacción).
- `status`: `PENDING` | `PAID`

---

## 4. Webhooks (Confirmación en Tiempo Real)
1. En `portal.pey.mx/developers`, clic en el ícono de engrane junto a tu API Key → **Crear Webhook** (1 webhook por API Key).
   - En desarrollo local, puedes exponer tu puerto con `cloudflared tunnel --url http://localhost:3000`.
2. Guarda el secreto generado (`whsec_...`) en `.env` como `PEY_WEBHOOK_SECRET`.
3. **Verificación de firma (Standard Webhooks):**
   - Usar el paquete npm `standardwebhooks`: `wh.verify(rawBodyString, req.headers)` (es importante pasar el **raw body** antes de `express.json()`).
   - Usar el header `webhook-id` como clave de idempotencia para no procesar dos veces el mismo pago.
4. **Evento principal para RokoPay:**
   - **`codi.qr.payment_received`**: Se dispara al recibir el pago del QR. Incluye `transactionId`, `codiQrId`, `amount`, `datePaid`, `numRef`, `concept`, `bankAccountId`, `metadata`.
   - Al recibirlo y verificarlo → emitir evento por **WebSocket** a `/screen` para agregar/reproducir la canción al instante.
