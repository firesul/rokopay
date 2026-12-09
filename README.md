# RokoPay — Rockola Digital en Tiempo Real con CoDi (Hackatón México 2026)

- **Equipo:** AstralX
- **Hackatón:** Hackatón México (`pey.build` — CoDi + API de Pey)
- **Cierre de entregas:** 15 de diciembre de 2026
- **Resultados:** 19 de diciembre de 2026

---

## 1. Idea Central y Flujo del Producto
Rockola digital en tiempo real para cafeterías, bares, restaurantes y eventos usando **CoDi** y la **API de Pey** (0% de comisión).

**Ciclo obligatorio para la demo:**
1. **Cobro:** El asistente escanea el QR del lugar desde su celular, elige una canción (normal o con prioridad) y paga al instante con CoDi mediante la API de Pey.
2. **Acción automática:** Al confirmarse el pago (webhook / polling de Pey), el servidor valida la transacción y agrega la canción a la cola (o la sube de prioridad).
3. **Resultado visible:** La pantalla pública del establecimiento se actualiza **en tiempo real vía WebSockets** y reproduce la canción sin intervención humana.

---

## 2. Arquitectura Propuesta (MVP en 4–5 días)

```text
[Celular Cliente] ---> [Backend Node.js + API Pey] ---> [WebSocket Server] ---> [Pantalla del Lugar]
  (Elige canción         (Crea cobro CoDi y               (Sincroniza cola         (Reproduce música +
   y paga CoDi)           verifica confirmación)           en vivo)                 muestra QR)
```

### Stack Tecnológico
- **Backend:** Node.js, Express (o HTTP nativo), `ws` (WebSockets), `dotenv`
- **Pagos:** API de Pey (CoDi)
- **Frontend:** HTML / CSS / JavaScript (ligero, rápido de desplegar) o Flutter Web
  - `/screen` → Pantalla del local (reproductor, cola en vivo, QR para pedir canciones)
  - `/` → Interfaz móvil para buscar/pedir canción y pagar con CoDi
- **Base de datos (opcional para MVP):** JSON en memoria/archivo o SQLite/MariaDB

---

## 3. Plan de Trabajo (Checklist)
- [ ] **Día 1:** Revisar documentación y obtener API Key / Sandbox de **Pey** en el portal (`pey.build`).
- [ ] **Día 2:** Levantar servidor Node.js + WebSockets (`feat/websockets`) y probar cola de canciones en vivo entre dos pestañas.
- [ ] **Día 3:** Conectar creación de cobro y confirmación de pago con la API de Pey (`feat/pey-api`).
- [ ] **Día 4:** Diseñar interfaz móvil y pantalla del local (`feat/ui`), probar flujo completo y desplegar (Railway / Render / Cloudflare Tunnel).
- [ ] **Día 5 (máx. 14–15 dic):** Grabar video demo (60–90 s) en pantalla dividida (celular paga → pantalla reacciona) y enviar en `pey.build/portal/projects`.

---

## 4. Qué pide el formulario "Enviar proyecto" en `pey.build`
- **`product`:** URL pública de la app funcionando (o repositorio si se despliega ahí).
- **`demo`:** Enlace al video demo (YouTube oculto, Loom o Google Drive público).
- **`Instrucciones para probarlo`:** Pasos breves para que el jurado pruebe `/screen` y `/` (y credenciales/modo prueba si aplica).

---

## 5. Flujo de Git y Branches en GitHub
- `main` → Versión estable y lista para la demo.
- `dev` → Integración de avances diarios.
- `feat/websockets` → Servidor WebSocket y cola en tiempo real.
- `feat/pey-api` → Integración de cobros CoDi y webhooks de Pey.
- `feat/ui` → Pantallas de cliente (`/`) y local (`/screen`).
