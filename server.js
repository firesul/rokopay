require('dotenv').config();
const crypto = require('crypto');
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const db = require('./src/db');
const { RoomManager, normalizeTheme } = require('./src/queue');
const { PeyService } = require('./src/pey');
const { searchYouTube, extractYouTubeId, fetchYouTubeMeta, parseExternalMusicUrl } = require('./src/youtube');

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const roomManager = new RoomManager();
const peyService = new PeyService();
const subscribedRooms = new Set();

// Seguridad: protección contra fuerza bruta en PIN, sesión única de admin por sala y límite de creación de salas
const PIN_MAX_FAILS = 5;
const PIN_SLUG_MAX_FAILS = 20;
const PIN_LOCK_MS = 15 * 60 * 1000; // 15 min
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas (turno completo)
const ROOM_CREATE_MAX_HOUR = 3;
const ROOM_CREATE_MAX_DAY = 8;

const MAX_PIN_ATTEMPTS = 5000;
const MAX_PIN_SLUG_ATTEMPTS = 2000;
const MAX_ADMIN_SESSIONS = 2000;
const MAX_ROOM_CREATIONS = 5000;

const pinAttemptStore = new Map(); // key: `${ip}:${slug}` -> { fails, lockedUntil, lastFailAt }
const pinSlugAttemptStore = new Map(); // key: slug -> { fails, lockedUntil, lastFailAt }
const activeAdminSessions = new Map(); // key: slug -> { token, sessionId, ip, createdAt, lastSeenAt }
const roomCreationStore = new Map(); // key: ip -> number[] timestamps

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  }
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  map.set(key, value);
}

function pruneSecurityStores() {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;

  for (const [k, rec] of pinAttemptStore) {
    if ((rec.lockedUntil && now >= rec.lockedUntil) || (!rec.lockedUntil && now - rec.lastFailAt >= PIN_LOCK_MS)) {
      pinAttemptStore.delete(k);
    }
  }
  for (const [k, rec] of pinSlugAttemptStore) {
    if ((rec.lockedUntil && now >= rec.lockedUntil) || (!rec.lockedUntil && now - rec.lastFailAt >= PIN_LOCK_MS)) {
      pinSlugAttemptStore.delete(k);
    }
  }
  for (const [slug, sess] of activeAdminSessions) {
    if (now - sess.lastSeenAt > ADMIN_SESSION_TTL_MS) {
      activeAdminSessions.delete(slug);
    }
  }
  for (const [ip, list] of roomCreationStore) {
    const fresh = list.filter((ts) => ts > dayAgo);
    if (fresh.length === 0) {
      roomCreationStore.delete(ip);
    } else if (fresh.length !== list.length) {
      roomCreationStore.set(ip, fresh);
    }
  }
}

const securityPruneTimer = setInterval(pruneSecurityStores, 10 * 60 * 1000);
securityPruneTimer.unref();
server.on('close', () => clearInterval(securityPruneTimer));

function getClientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function safeEqualString(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkRoomCreationLimit(ip) {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const hourAgo = now - 60 * 60 * 1000;
  const list = (roomCreationStore.get(ip) || []).filter((ts) => ts > dayAgo);
  if (list.length === 0) {
    roomCreationStore.delete(ip);
  } else {
    setBoundedMap(roomCreationStore, ip, list, MAX_ROOM_CREATIONS);
  }
  const lastHourCount = list.filter((ts) => ts > hourAgo).length;
  if (lastHourCount >= ROOM_CREATE_MAX_HOUR) {
    return `Límite de seguridad: máximo ${ROOM_CREATE_MAX_HOUR} salas por hora desde esta conexión.`;
  }
  if (list.length >= ROOM_CREATE_MAX_DAY) {
    return `Límite diario alcanzado: máximo ${ROOM_CREATE_MAX_DAY} salas cada 24 horas.`;
  }
  return null;
}

function recordRoomCreation(ip) {
  const now = Date.now();
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const list = (roomCreationStore.get(ip) || []).filter((ts) => ts > dayAgo);
  list.push(now);
  setBoundedMap(roomCreationStore, ip, list, MAX_ROOM_CREATIONS);
}

function checkSinglePinBucket(store, key) {
  const rec = store.get(key);
  if (!rec) return null;
  const now = Date.now();
  if (rec.lockedUntil && now < rec.lockedUntil) {
    const mins = Math.max(1, Math.ceil((rec.lockedUntil - now) / 60000));
    return {
      locked: true,
      retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000),
      message: `Demasiados intentos fallidos. Bloqueado por seguridad durante ${mins} min.`
    };
  }
  if (rec.lockedUntil && now >= rec.lockedUntil) {
    store.delete(key);
  }
  return null;
}

function checkPinRateLimit(ip, slug) {
  return (
    checkSinglePinBucket(pinAttemptStore, `${ip}:${slug}`) ||
    checkSinglePinBucket(pinSlugAttemptStore, slug)
  );
}

async function registerPinFailure(ip, slug) {
  const ipKey = `${ip}:${slug}`;
  const now = Date.now();

  const prevIp = pinAttemptStore.get(ipKey);
  const ipFails = prevIp && now - prevIp.lastFailAt < PIN_LOCK_MS ? prevIp.fails + 1 : 1;
  const ipLockedUntil = ipFails >= PIN_MAX_FAILS ? now + PIN_LOCK_MS : 0;
  setBoundedMap(pinAttemptStore, ipKey, { fails: ipFails, lastFailAt: now, lockedUntil: ipLockedUntil }, MAX_PIN_ATTEMPTS);

  const prevSlug = pinSlugAttemptStore.get(slug);
  const slugFails = prevSlug && now - prevSlug.lastFailAt < PIN_LOCK_MS ? prevSlug.fails + 1 : 1;
  const slugLockedUntil = slugFails >= PIN_SLUG_MAX_FAILS ? now + PIN_LOCK_MS : 0;
  setBoundedMap(pinSlugAttemptStore, slug, { fails: slugFails, lastFailAt: now, lockedUntil: slugLockedUntil }, MAX_PIN_SLUG_ATTEMPTS);

  // Retraso anti-script
  await new Promise((r) => setTimeout(r, 350));
  const remaining = Math.max(0, Math.min(PIN_MAX_FAILS - ipFails, PIN_SLUG_MAX_FAILS - slugFails));
  if (ipLockedUntil || slugLockedUntil) {
    return {
      status: 429,
      message: 'Demasiados intentos fallidos. Panel bloqueado 15 min por seguridad.'
    };
  }
  return {
    status: 401,
    message: `PIN incorrecto. Te quedan ${remaining} ${remaining === 1 ? 'intento' : 'intentos'}.`
  };
}

function clearPinFailures(ip, slug) {
  pinAttemptStore.delete(`${ip}:${slug}`);
  pinSlugAttemptStore.delete(slug);
}

function sanitizeText(input, maxLen = 100) {
  return String(input || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeSlug(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

function ensureRoomSubscription(queue) {
  if (!queue || subscribedRooms.has(queue.slug)) return;
  subscribedRooms.add(queue.slug);
  queue.subscribe((state) => {
    broadcastToRoom(queue.slug, { type: 'state', data: state });
  });
}

async function getRoomQueueOrThrow(slug = 'astralx') {
  const clean = normalizeSlug(slug) || 'astralx';
  const queue = await roomManager.getOrCreateQueue(clean);
  if (queue) ensureRoomSubscription(queue);
  return queue;
}

async function enqueueOrderIfNeeded(order, amountOverride) {
  if (!order || order.enqueued) return null;
  if (order._enqueuePromise) {
    return order._enqueuePromise;
  }

  const work = (async () => {
    const meta = order.metadata || {};
    const roomSlug = normalizeSlug(meta.room) || 'astralx';
    const queue = await getRoomQueueOrThrow(roomSlug);
    const targetQueue = queue || (await getRoomQueueOrThrow('astralx'));

    const result = targetQueue.enqueuePaidSong({
      orderId: order.id,
      songId: meta.songId,
      title: meta.title,
      artist: meta.artist,
      youtubeId: meta.youtubeId,
      coverColor: meta.coverColor,
      requestedBy: meta.requestedBy,
      amount: amountOverride || order.amount,
      priority: meta.priority === true || meta.priority === 'true',
      transactionId: order.transactionId
    });

    order.enqueued = true;

    if (!result) return null;

    db.markOrderPaidDb({
      id: order.id,
      roomSlug: targetQueue.slug,
      transactionId: order.transactionId,
      amount: amountOverride || order.amount,
      queueStatus: result.queueStatus,
      metadata: {
        ...meta,
        orderType: order.type || 'qr',
        concept: order.concept,
        numRef: order.numRef
      }
    }).catch((err) => console.error('Error guardando pago en Neon:', err.message));

    broadcastEventToRoom(targetQueue.slug, 'payment_confirmed', {
      orderId: order.id,
      song: result.entry
    });

    return result.entry;
  })();

  order._enqueuePromise = work;
  try {
    return await work;
  } finally {
    if (order._enqueuePromise === work) {
      delete order._enqueuePromise;
    }
  }
}

// Webhook de Pey requiere rawBody ANTES de express.json() para verificar firma Standard Webhooks
app.post('/api/webhooks/pey', express.raw({ type: 'application/json', limit: '64kb' }), async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }
    const rawBody = req.body.toString('utf8');
    const { duplicate, event } = peyService.verifyWebhook(rawBody, req.headers);

    if (duplicate) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    const eventType = event?.type || event?.event || '';
    const payload = event?.data || event;

    const isQrPayment =
      eventType === 'codi.qr.payment_received' ||
      (!eventType && Boolean(payload?.codiQrId) && String(payload?.status || '').toUpperCase() === 'PAID');

    if (isQrPayment) {
      const codiQrId = payload?.codiQrId || payload?.id;
      if (codiQrId) {
        const result =
          peyService.markOrderPaid(codiQrId, payload.transactionId) ||
          peyService.recoverPaidOrder({
            id: codiQrId,
            transactionId: payload.transactionId,
            amount: payload.amount,
            concept: payload.concept,
            numRef: payload.numRef,
            metadata: payload.metadata?.externalMetadata || payload.metadata,
            type: 'qr'
          });

        if (result) {
          await enqueueOrderIfNeeded(result.order, payload.amount);
        }
      }
    } else if (eventType === 'codi.pn.payment_received' && (payload?.transactionId || payload?.id)) {
      const txId = payload.transactionId || payload.id;
      const result =
        peyService.markOrderPaid(txId, txId) ||
        peyService.recoverPaidOrder({
          id: txId,
          transactionId: txId,
          amount: payload.amount,
          concept: payload.concept,
          numRef: payload.numRef,
          metadata: payload.metadata?.externalMetadata || payload.metadata,
          type: 'pn'
        });

      if (result) {
        await enqueueOrderIfNeeded(result.order, payload.amount);
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook Pey inválido:', err.message);
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }
});

// Límite ampliado solo para creación de sala / tema (soporta logo base64 hasta ~160 KB)
const largeJsonParser = express.json({ limit: '256kb' });
app.post('/api/rooms', largeJsonParser);
app.post('/api/rooms/:slug/theme', largeJsonParser);
app.use(express.json({ limit: '64kb' }));
app.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Solicitud demasiado grande' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'JSON inválido' });
  }
  return next(err);
});

app.use(express.static(path.join(__dirname, 'public'), { index: false }));

// Rutas de vistas principales y Multi-Salas
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
});

app.get('/app', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/screen', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'screen.html'));
});

app.get('/crear', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'crear.html'));
});

app.get('/salas', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'crear.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/s/:slug', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/s/:slug/screen', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'screen.html'));
});

app.get('/s/:slug/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Estado inicial y keepalive
app.get('/api/state', async (req, res) => {
  try {
    const queue = await getRoomQueueOrThrow(req.query.room || 'astralx');
    if (!queue) return res.status(404).json({ error: 'Sala no encontrada' });
    res.json({
      ...queue.getState({ includeTheme: true }),
      pey: peyService.getModeInfo()
    });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo cargar la sala' });
  }
});

app.get('/api/ping', (req, res) => {
  res.json({ ok: true, db: db.isDbEnabled(), ts: Date.now() });
});

app.get('/api/catalog', async (req, res) => {
  try {
    const q = sanitizeText(req.query.q, 220);
    const queue = await getRoomQueueOrThrow(req.query.room || 'astralx');
    if (!queue) return res.status(404).json({ error: 'Sala no encontrada' });
    res.json({
      songs: queue.getCatalog(q),
      pricing: queue.pricing
    });
  } catch (err) {
    console.error('Error cargando catálogo:', err.message);
    res.status(500).json({ error: 'No se pudo cargar el catálogo' });
  }
});

// API Multi-Salas
app.get('/api/rooms', async (req, res) => {
  try {
    let rooms;
    if (db.isDbEnabled()) {
      rooms = await db.listRooms();
    } else {
      if (roomManager.rooms.size === 0 || !roomManager.rooms.has('astralx')) {
        await getRoomQueueOrThrow('astralx');
      }
      rooms = Array.from(roomManager.rooms.values()).map((q) => ({
        slug: q.slug,
        name: q.name,
        venueType: q.venueType,
        normalPrice: q.pricing.normal.amount,
        vipPrice: q.pricing.priority.amount,
        hasUserPin: q.hasUserPin(),
        totalRevenue: q.totalRevenue,
        totalSongsPaid: q.totalSongsPaid
      }));
    }
    res.json({ rooms, dbEnabled: db.isDbEnabled() });
  } catch (err) {
    res.status(500).json({ error: 'Error listando salas' });
  }
});

app.post('/api/rooms', async (req, res) => {
  let slug = '';
  try {
    const clientIp = getClientIp(req);
    const limitErr = checkRoomCreationLimit(clientIp);
    if (limitErr) {
      return res.status(429).json({ error: limitErr });
    }

    const name = sanitizeText(req.body?.name, 48);
    const venueType = sanitizeText(req.body?.venueType || 'Cafetería / Bar', 32) || 'Cafetería / Bar';
    const rawSlug = sanitizeText(req.body?.slug || name, 40);
    slug = normalizeSlug(rawSlug);
    const rawNormalPrice = Number(req.body?.normalPrice ?? 0.01);
    const rawVipPrice = Number(req.body?.vipPrice ?? 0.05);
    const normalPrice = Number.isFinite(rawNormalPrice) ? Math.round(rawNormalPrice * 100) / 100 : NaN;
    const vipPrice = Number.isFinite(rawVipPrice) ? Math.round(rawVipPrice * 100) / 100 : NaN;
    const adminPin = sanitizeText(req.body?.adminPin || '1234', 12);
    const userPin = sanitizeText(req.body?.userPin ?? '', 12);
    const theme = req.body?.theme ? normalizeTheme(req.body.theme) : undefined;

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Escribe el nombre de tu negocio o evento' });
    }
    if (!slug || slug.length < 2) {
      return res.status(400).json({ error: 'El identificador de sala debe tener al menos 2 caracteres' });
    }
    if (!Number.isFinite(normalPrice) || normalPrice < 0.01 || normalPrice > 5000) {
      return res.status(400).json({ error: 'Precio normal inválido (mínimo $0.01)' });
    }
    if (!Number.isFinite(vipPrice) || vipPrice < normalPrice || vipPrice > 10000) {
      return res.status(400).json({ error: 'El precio VIP debe ser mayor o igual al normal' });
    }
    if (!/^\d{4,8}$/.test(adminPin)) {
      return res.status(400).json({ error: 'El PIN de administrador debe tener de 4 a 8 dígitos' });
    }
    if (userPin && !/^\d{4,8}$/.test(userPin)) {
      return res.status(400).json({ error: 'El PIN de usuarios debe tener de 4 a 8 dígitos (o dejarse vacío)' });
    }
    if (userPin && userPin === adminPin) {
      return res.status(400).json({ error: 'El PIN de usuarios y el PIN de administrador deben ser diferentes' });
    }

    if (db.isDbEnabled()) {
      const existing = await db.getRoom(slug);
      if (existing) {
        return res.status(409).json({ error: `Ya existe una sala con el enlace /s/${slug}` });
      }
      const created = await db.createRoom({ slug, name, venueType, normalPrice, vipPrice, adminPin, userPin, theme });
      const { adminPin: _omitPin, userPin: _omitUserPin, ...publicRoom } = created;
      const q = roomManager.createInMemoryQueue({ ...publicRoom, adminPin, userPin });
      ensureRoomSubscription(q);
      recordRoomCreation(clientIp);
      return res.status(201).json({ room: publicRoom });
    }

    if (roomManager.rooms.has(slug)) {
      return res.status(409).json({ error: `Ya existe una sala con el enlace /s/${slug}` });
    }
    const publicRoom = { slug, name, venueType, normalPrice, vipPrice, hasUserPin: Boolean(userPin), theme: normalizeTheme(theme) };
    const q = roomManager.createInMemoryQueue({ ...publicRoom, adminPin, userPin });
    ensureRoomSubscription(q);
    recordRoomCreation(clientIp);
    return res.status(201).json({ room: publicRoom });
  } catch (err) {
    if (err?.code === '23505') {
      return res.status(409).json({ error: `Ya existe una sala con el enlace /s/${slug}` });
    }
    console.error('Error creando sala:', err.message);
    return res.status(500).json({ error: 'No se pudo crear la sala' });
  }
});

async function resolveRoomForAuth(slug) {
  if (db.isDbEnabled()) {
    return db.getRoom(slug);
  }
  const q = roomManager.rooms.get(slug);
  if (q) {
    return {
      slug: q.slug,
      name: q.name,
      venueType: q.venueType,
      normalPrice: q.pricing.normal.amount,
      vipPrice: q.pricing.priority.amount,
      adminPin: q.getAdminPin(),
      userPin: q.getUserPin()
    };
  }
  if (slug === 'astralx') {
    return { slug: 'astralx', name: 'RokoPay · AstralX', venueType: 'Sala Principal', normalPrice: 0.01, vipPrice: 0.05, adminPin: '1234', userPin: '' };
  }
  return null;
}

// Login exclusivo de Panel Dueño (1 sola sesión activa por sala + anti-fuerza bruta)
app.post('/api/rooms/:slug/admin/login', async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug) || 'astralx';
    const ip = getClientIp(req);
    const lock = checkPinRateLimit(ip, slug);
    if (lock) {
      return res.status(429).json({ error: lock.message, retryAfterSec: lock.retryAfterSec });
    }

    const room = await resolveRoomForAuth(slug);
    if (!room) {
      return res.status(404).json({ error: 'Sala no encontrada' });
    }

    const pin = sanitizeText(req.body?.pin || req.headers['x-admin-pin'], 16);
    if (!pin || !safeEqualString(pin, room.adminPin)) {
      const fail = await registerPinFailure(ip, slug);
      return res.status(fail.status).json({ error: fail.message });
    }

    clearPinFailures(ip, slug);
    const token = crypto.randomBytes(24).toString('hex');
    const sessionId = crypto.randomBytes(8).toString('hex');
    const hadPrevious = activeAdminSessions.has(slug);

    setBoundedMap(
      activeAdminSessions,
      slug,
      {
        token,
        sessionId,
        ip,
        createdAt: Date.now(),
        lastSeenAt: Date.now()
      },
      MAX_ADMIN_SESSIONS
    );

    if (hadPrevious) {
      broadcastEventToRoom(slug, 'admin_session_replaced', { activeSessionId: sessionId });
    }

    return res.json({
      ok: true,
      token,
      sessionId,
      replacedPrevious: hadPrevious,
      room: { slug: room.slug, name: room.name }
    });
  } catch (err) {
    console.error('Error en login admin:', err.message);
    return res.status(500).json({ error: 'No se pudo iniciar sesión' });
  }
});

app.post('/api/rooms/:slug/admin/logout', (req, res) => {
  const slug = normalizeSlug(req.params.slug) || 'astralx';
  const token = sanitizeText(req.headers['x-admin-token'], 128);
  const current = activeAdminSessions.get(slug);
  if (current && token && safeEqualString(token, current.token)) {
    activeAdminSessions.delete(slug);
  }
  return res.json({ ok: true });
});

async function authorizeAdmin(req, res, { allowPinDirect = false } = {}) {
  const slug = normalizeSlug(req.params.slug) || 'astralx';
  const ip = getClientIp(req);
  const room = await resolveRoomForAuth(slug);
  if (!room) {
    res.status(404).json({ error: 'Sala no encontrada' });
    return null;
  }

  // 1. Validar token de sesión única si se envía
  const token = sanitizeText(req.headers['x-admin-token'], 128);
  const directPin = sanitizeText(req.headers['x-admin-pin'] || req.body?.pin, 16);
  if (token) {
    const active = activeAdminSessions.get(slug);
    if (active && Date.now() - active.lastSeenAt <= ADMIN_SESSION_TTL_MS && safeEqualString(token, active.token)) {
      active.lastSeenAt = Date.now();
      return room;
    }
    if (active && Date.now() - active.lastSeenAt > ADMIN_SESSION_TTL_MS) {
      activeAdminSessions.delete(slug);
    }
    // Si se permite PIN directo (ej. tecla E en /screen) y el usuario escribió su PIN, continuar a validar el PIN en lugar de bloquear por token viejo
    if (!(allowPinDirect && directPin)) {
      const expired = !active || Date.now() - active.lastSeenAt > ADMIN_SESSION_TTL_MS;
      res.status(401).json({
        error: expired
          ? 'Sesión expirada. Vuelve a ingresar tu PIN.'
          : 'Tu sesión se cerró porque el panel se abrió en otro dispositivo.',
        code: expired ? 'SESSION_EXPIRED' : 'SESSION_REPLACED'
      });
      return null;
    }
  }

  // 2. Para acciones rápidas (ej. tecla E fuera del panel) permitir PIN protegido contra fuerza bruta
  if (allowPinDirect) {
    const lock = checkPinRateLimit(ip, slug);
    if (lock) {
      res.status(429).json({ error: lock.message, retryAfterSec: lock.retryAfterSec });
      return null;
    }
    if (!directPin || !safeEqualString(directPin, room.adminPin)) {
      const fail = await registerPinFailure(ip, slug);
      res.status(fail.status).json({ error: fail.message });
      return null;
    }
    clearPinFailures(ip, slug);
    return room;
  }

  res.status(401).json({ error: 'Inicia sesión con tu PIN de dueño', code: 'AUTH_REQUIRED' });
  return null;
}

app.get('/api/rooms/:slug/admin', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const queue = await getRoomQueueOrThrow(room.slug);
    const adminData = db.isDbEnabled()
      ? await db.getRoomAdminStats(room.slug)
      : {
          kpis: {
            totalRevenue: queue.totalRevenue,
            todayRevenue: queue.totalRevenue,
            totalSongsPaid: queue.totalSongsPaid,
            vipCount: 0,
            normalCount: queue.totalSongsPaid
          },
          recentOrders: [],
          topSongs: []
        };

    // Comisiones ahorradas vs terminal bancaria tradicional (~3.5% + IVA = 4.06%)
    const feesSaved = Number(((adminData.kpis?.totalRevenue || 0) * 0.0406).toFixed(4));

    res.json({
      room: {
        slug: room.slug,
        name: room.name,
        venueType: room.venueType,
        normalPrice: queue.pricing.normal.amount,
        vipPrice: queue.pricing.priority.amount,
        theme: queue.theme
      },
      kpis: {
        ...adminData.kpis,
        feesSaved
      },
      recentOrders: adminData.recentOrders,
      topSongs: adminData.topSongs,
      liveState: queue.getState({ includeTheme: false }),
      pey: peyService.getModeInfo()
    });
  } catch (err) {
    console.error('Error cargando admin:', err.message);
    res.status(500).json({ error: 'No se pudo cargar el tablero' });
  }
});

app.post('/api/rooms/:slug/pricing', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const rawNormalPrice = Number(req.body?.normalPrice);
    const rawVipPrice = Number(req.body?.vipPrice);
    const normalPrice = Number.isFinite(rawNormalPrice) ? Math.round(rawNormalPrice * 100) / 100 : NaN;
    const vipPrice = Number.isFinite(rawVipPrice) ? Math.round(rawVipPrice * 100) / 100 : NaN;
    if (!Number.isFinite(normalPrice) || normalPrice < 0.01 || normalPrice > 5000) {
      return res.status(400).json({ error: 'Precio normal inválido' });
    }
    if (!Number.isFinite(vipPrice) || vipPrice < normalPrice || vipPrice > 10000) {
      return res.status(400).json({ error: 'Precio VIP inválido' });
    }
    if (db.isDbEnabled()) {
      await db.updateRoomPricing(room.slug, { normalPrice, vipPrice });
    }
    const queue = await getRoomQueueOrThrow(room.slug);
    queue.updatePricing({ normalPrice, vipPrice });
    res.json({ ok: true, pricing: queue.pricing });
  } catch (err) {
    res.status(500).json({ error: 'No se pudieron actualizar los precios' });
  }
});

app.post('/api/rooms/:slug/clear', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const queue = await getRoomQueueOrThrow(room.slug);
    queue.clearQueue();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo limpiar la cola' });
  }
});

app.post('/api/rooms/:slug/theme', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res, { allowPinDirect: true });
    if (!room) return;
    const queue = await getRoomQueueOrThrow(room.slug);
    const nextTheme = normalizeTheme({ ...queue.theme, ...(req.body?.theme || req.body || {}) });
    if (db.isDbEnabled()) {
      await db.updateRoomTheme(room.slug, nextTheme);
    }
    const updatedTheme = queue.updateTheme(nextTheme);
    broadcastToRoom(room.slug, {
      type: 'theme',
      data: {
        theme: updatedTheme,
        themeVersion: queue.themeVersion
      }
    });
    res.json({ ok: true, theme: updatedTheme, themeVersion: queue.themeVersion });
  } catch (err) {
    console.error('Error actualizando tema:', err.message);
    res.status(500).json({ error: 'No se pudo actualizar el tema de la sala' });
  }
});

// Facturas que se concilian solas: actualizar RFC/Razón Social en un comprobante
app.post('/api/rooms/:slug/invoices/:orderId/fiscal', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const orderId = sanitizeText(req.params.orderId, 128);
    const rfcReceptor = sanitizeText(req.body?.rfcReceptor || 'XAXX010101000', 13).toUpperCase();
    const razonSocial = sanitizeText(req.body?.razonSocial || 'PÚBLICO EN GENERAL', 80).toUpperCase();
    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfcReceptor)) {
      return res.status(400).json({ error: 'Formato de RFC inválido (ej. XAXX010101000)' });
    }
    if (!db.isDbEnabled()) {
      return res.json({ ok: true, invoice: { id: orderId, rfcReceptor, razonSocial, reconciled: true } });
    }
    const updated = await db.updateOrderFiscalData(room.slug, orderId, { rfcReceptor, razonSocial });
    if (!updated) return res.status(404).json({ error: 'Comprobante no encontrado' });
    return res.json({ ok: true, invoice: updated });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo actualizar los datos fiscales' });
  }
});

// Exportar corte conciliado CSV para contabilidad
app.get('/api/rooms/:slug/invoices/csv', async (req, res) => {
  try {
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const rows = db.isDbEnabled() ? await db.listReconciledInvoices(room.slug) : [];
    const csvEsc = (v) => {
      let s = String(v ?? '');
      const startsDangerous = /^[=+\-@\t\r]/.test(s);
      s = s.replace(/[\r\n]+/g, ' ');
      if (startsDangerous || /^[=+\-@\t]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = [
      'Folio', 'Fecha_Pago', 'Concepto', 'Modalidad', 'Subtotal_MXN', 'IVA_16_MXN', 'Total_MXN',
      'Ref_CoDi', 'Transaccion_Pey', 'RFC_Receptor', 'Razon_Social', 'Conciliacion'
    ].join(',');
    const lines = rows.map((r) => {
      const total = Number(r.amount) || 0;
      const subtotal = total / 1.16;
      const iva = total - subtotal;
      return [
        csvEsc(r.invoiceFolio || ''),
        csvEsc(r.paidAt ? new Date(r.paidAt).toISOString() : ''),
        csvEsc(`${r.title} - ${r.artist}`),
        csvEsc(`${String(r.orderType || 'qr').toUpperCase()} ${r.priority ? 'VIP' : 'Normal'}`),
        subtotal.toFixed(2),
        iva.toFixed(2),
        total.toFixed(2),
        csvEsc(r.numRef || ''),
        csvEsc(r.transactionId || ''),
        csvEsc(r.rfcReceptor || 'XAXX010101000'),
        csvEsc(r.razonSocial || 'PÚBLICO EN GENERAL'),
        csvEsc(r.reconciled ? 'CONCILIADA_AUTO' : 'PENDIENTE')
      ].join(',');
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="conciliacion-${room.slug}.csv"`);
    res.send('\uFEFF' + [header, ...lines].join('\n'));
  } catch (err) {
    res.status(500).json({ error: 'No se pudo exportar el CSV conciliado' });
  }
});

// Buscador real en YouTube
app.get('/api/youtube/search', async (req, res) => {
  try {
    const q = sanitizeText(req.query.q, 220);
    if (!q) return res.json({ songs: [] });
    const songs = await searchYouTube(q);
    res.json({ songs });
  } catch (err) {
    console.error('Error buscando en YouTube:', err.message);
    res.status(502).json({ error: 'No se pudo buscar en YouTube' });
  }
});

// QR dinámico para que /screen muestre el enlace hacia la vista móvil de su sala
app.get('/api/room-qr', async (req, res) => {
  try {
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const protocol = rawProto === 'https' ? 'https' : 'http';
    const host = sanitizeText(
      String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`).split(',')[0],
      200
    );
    const roomSlug = normalizeSlug(req.query.room) || 'astralx';
    const defaultUrl = `${protocol}://${host}/s/${roomSlug}`;
    let targetUrl = defaultUrl;

    if (req.query.url) {
      const rawUrl = String(req.query.url).trim();
      if (rawUrl.length > 500) {
        return res.status(400).json({ error: 'URL demasiado larga' });
      }
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch (_) {
        return res.status(400).json({ error: 'URL inválida' });
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return res.status(400).json({ error: 'Protocolo de URL no permitido' });
      }
      targetUrl = parsed.toString();
    }

    const qrDataUrl = await QRCode.toDataURL(targetUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#0b0b14', light: '#ffffff' }
    });
    res.json({ url: targetUrl, qrImage: qrDataUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function resolveSongTrack(queue, { songId, customTitle, customArtist, bodyTitle, bodyArtist, bodyYoutubeId }) {
  const song = queue ? queue.findSong(songId) : null;
  const rawInput = sanitizeText(song?.title || customTitle || bodyTitle, 220);
  if (!rawInput) return null;

  let title = rawInput.slice(0, 60);
  let artist = sanitizeText(song?.artist || customArtist || bodyArtist, 50);
  let youtubeId =
    extractYouTubeId(bodyYoutubeId) ||
    extractYouTubeId(rawInput) ||
    song?.youtubeId ||
    null;

  if (youtubeId && (extractYouTubeId(rawInput) || /^https?:\/\//i.test(rawInput))) {
    const meta = await fetchYouTubeMeta(youtubeId);
    title = meta.title.slice(0, 60);
    if (!artist || artist === 'Pedido especial') artist = meta.artist.slice(0, 50);
  }

  if (!youtubeId) {
    try {
      const isExtLink = Boolean(parseExternalMusicUrl(rawInput));
      const searchTerm = isExtLink
        ? rawInput
        : [rawInput, artist !== 'Pedido especial' ? artist : ''].filter(Boolean).join(' ');
      const results = await searchYouTube(searchTerm);
      if (results.length > 0) {
        youtubeId = results[0].youtubeId;
        if (isExtLink) {
          title = results[0].title.slice(0, 60);
          artist = results[0].artist.slice(0, 50);
        } else if (!artist || artist === 'Pedido especial') {
          artist = results[0].artist.slice(0, 50);
        }
      }
    } catch (err) {
      console.error('Error resolviendo canción personalizada en YouTube:', err.message);
    }
  }

  return {
    songId: song?.id || sanitizeText(songId, 64) || (youtubeId ? `yt-${youtubeId}` : `custom-${Date.now()}`),
    title,
    artist: artist || 'YouTube',
    youtubeId: youtubeId || '',
    coverColor: song?.coverColor || '#ff5a1f'
  };
}

async function verifyRoomAccessForOrder(req, res, queue) {
  if (!queue.hasUserPin()) return true;

  const adminToken = sanitizeText(req.headers['x-admin-token'], 128);
  const activeSession = activeAdminSessions.get(queue.slug);
  if (adminToken && activeSession) {
    const isFresh = Date.now() - activeSession.lastSeenAt <= ADMIN_SESSION_TTL_MS;
    if (isFresh && safeEqualString(adminToken, activeSession.token)) {
      activeSession.lastSeenAt = Date.now();
      return true;
    }
    if (!isFresh) {
      activeAdminSessions.delete(queue.slug);
    }
  }

  const providedPin = String(req.headers['x-room-pin'] || req.headers['x-admin-pin'] || req.body?.roomPin || '').trim();
  if (!providedPin) {
    res.status(401).json({ error: 'Ingresa el PIN de la sala para pedir canciones', code: 'ROOM_PIN_REQUIRED' });
    return false;
  }

  const clientIp = getClientIp(req);
  const lock = checkPinRateLimit(clientIp, queue.slug);
  if (lock) {
    res.status(429).json({ error: lock.message, retryAfterSec: lock.retryAfterSec, code: 'PIN_LOCKED' });
    return false;
  }

  const validPin = safeEqualString(providedPin, queue.getUserPin()) || safeEqualString(providedPin, queue.getAdminPin());
  if (validPin) {
    clearPinFailures(clientIp, queue.slug);
    return true;
  }

  const fail = await registerPinFailure(clientIp, queue.slug);
  res.status(fail.status).json({
    error: fail.message,
    code: fail.status === 429 ? 'PIN_LOCKED' : 'ROOM_PIN_REQUIRED'
  });
  return false;
}

// Crear cobro CoDi (QR) vía API de Pey
app.post('/api/codi/qr', async (req, res) => {
  try {
    const {
      songId,
      tier = 'normal',
      requestedBy = 'Anónimo',
      customTitle,
      customArtist,
      title: bodyTitle,
      artist: bodyArtist,
      youtubeId: bodyYoutubeId,
      room = 'astralx'
    } = req.body || {};

    const roomSlug = normalizeSlug(room) || 'astralx';
    const queue = await getRoomQueueOrThrow(roomSlug);
    if (!queue) {
      return res.status(404).json({ error: 'Sala no encontrada' });
    }

    if (!Object.prototype.hasOwnProperty.call(queue.pricing, tier)) {
      return res.status(400).json({ error: 'Nivel de prioridad inválido' });
    }

    if (!(await verifyRoomAccessForOrder(req, res, queue))) {
      return;
    }

    const track = await resolveSongTrack(queue, {
      songId,
      customTitle,
      customArtist,
      bodyTitle,
      bodyArtist,
      bodyYoutubeId
    });

    if (!track) {
      return res.status(400).json({ error: 'Selecciona una canción válida' });
    }
    if (!track.youtubeId) {
      return res.status(404).json({ error: 'No encontramos esa canción en YouTube. Intenta buscarla arriba.' });
    }

    const plan = queue.pricing[tier];
    const cleanRequestedBy = sanitizeText(requestedBy, 24) || 'Anónimo';

    const order = await peyService.createCodiQr({
      amount: plan.amount,
      concept: `RokoPay: ${track.title}`.slice(0, 40),
      metadata: {
        songId: track.songId,
        title: track.title,
        artist: track.artist,
        youtubeId: track.youtubeId,
        coverColor: track.coverColor,
        requestedBy: cleanRequestedBy,
        priority: plan.priority,
        room: queue.slug
      }
    });

    db.insertPendingOrder(order).catch((err) => console.error('Error insertando orden QR en Neon:', err.message));

    res.status(201).json({
      id: order.id,
      amount: order.amount,
      concept: order.concept,
      numRef: order.numRef,
      status: order.status,
      qrImage: order.qrImage,
      mode: order.mode,
      youtubeId: track.youtubeId,
      title: track.title,
      artist: track.artist
    });
  } catch (err) {
    console.error('Error creando QR CoDi:', err.message);
    res.status(err.statusCode || 502).json({ error: err.message });
  }
});

// Crear cobro por Notificación Push CoDi (10 dígitos) vía API de Pey
app.post('/api/codi/pn', async (req, res) => {
  try {
    const {
      songId,
      tier = 'normal',
      requestedBy = 'Anónimo',
      customTitle,
      customArtist,
      title: bodyTitle,
      artist: bodyArtist,
      youtubeId: bodyYoutubeId,
      phoneNumber,
      room = 'astralx'
    } = req.body || {};

    const roomSlug = normalizeSlug(room) || 'astralx';
    const queue = await getRoomQueueOrThrow(roomSlug);
    if (!queue) {
      return res.status(404).json({ error: 'Sala no encontrada' });
    }

    if (!Object.prototype.hasOwnProperty.call(queue.pricing, tier)) {
      return res.status(400).json({ error: 'Nivel de prioridad inválido' });
    }

    if (!(await verifyRoomAccessForOrder(req, res, queue))) {
      return;
    }

    const cleanPhone = String(phoneNumber || '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Ingresa un número celular válido de 10 dígitos' });
    }

    const track = await resolveSongTrack(queue, {
      songId,
      customTitle,
      customArtist,
      bodyTitle,
      bodyArtist,
      bodyYoutubeId
    });

    if (!track) {
      return res.status(400).json({ error: 'Selecciona una canción válida' });
    }
    if (!track.youtubeId) {
      return res.status(404).json({ error: 'No encontramos esa canción en YouTube. Intenta buscarla arriba.' });
    }

    const plan = queue.pricing[tier];
    const cleanRequestedBy = sanitizeText(requestedBy, 24) || 'Anónimo';

    const order = await peyService.createCodiPush({
      amount: plan.amount,
      phoneNumber: cleanPhone,
      concept: `RokoPay: ${track.title}`.slice(0, 40),
      metadata: {
        songId: track.songId,
        title: track.title,
        artist: track.artist,
        youtubeId: track.youtubeId,
        coverColor: track.coverColor,
        requestedBy: cleanRequestedBy,
        priority: plan.priority,
        room: queue.slug
      }
    });

    db.insertPendingOrder(order).catch((err) => console.error('Error insertando orden PN en Neon:', err.message));

    res.status(200).json({
      id: order.id,
      codiId: order.codiId,
      amount: order.amount,
      concept: order.concept,
      numRef: order.numRef,
      status: order.status,
      mode: order.mode,
      type: 'pn',
      youtubeId: track.youtubeId,
      title: track.title,
      artist: track.artist
    });
  } catch (err) {
    console.error('Error enviando Notificación Push CoDi:', err.message);
    res.status(err.statusCode || 502).json({ error: err.message });
  }
});

// Polling de respaldo: consulta si el cobro CoDi ya fue pagado
app.get('/api/codi/status/:id', async (req, res) => {
  try {
    const id = sanitizeText(req.params.id, 128);
    if (!id) return res.status(400).json({ error: 'ID inválido' });

    const order = await peyService.checkQrStatus(id);
    if (!order) {
      return res.status(404).json({ error: 'Cobro no encontrado' });
    }

    if (order.status === 'PAID') {
      await enqueueOrderIfNeeded(order);
    }

    res.json({
      id: order.id,
      status: order.status,
      transactionId: order.transactionId || null,
      mode: order.mode
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Simular pago en Modo Demo (solo disponible cuando peyService.isDemoMode === true)
app.post('/api/codi/demo-pay/:id', async (req, res) => {
  try {
    if (!peyService.isDemoMode) {
      return res.status(403).json({ error: 'Simulación deshabilitada en modo producción' });
    }
    const id = sanitizeText(req.params.id, 128);
    if (!id) return res.status(400).json({ error: 'ID inválido' });

    const result = peyService.markOrderPaid(id, `demo_tx_${Date.now()}`);
    if (!result) {
      return res.status(404).json({ error: 'Cobro demo no encontrado' });
    }
    const { order } = result;
    await enqueueOrderIfNeeded(order);
    res.json({ ok: true, status: 'PAID', transactionId: order.transactionId });
  } catch (err) {
    console.error('Error en demo-pay:', err.message);
    res.status(500).json({ error: 'No se pudo completar el pago demo' });
  }
});

// Verificar PIN de sala (distingue rol 'admin' vs 'user' con protección anti-fuerza bruta)
app.post('/api/rooms/:slug/verify-pin', async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug) || 'astralx';
    const room = await resolveRoomForAuth(slug);
    if (!room) return res.status(404).json({ error: 'Sala no encontrada' });

    const clientIp = getClientIp(req);
    const lock = checkPinRateLimit(clientIp, slug);
    if (lock) {
      return res.status(429).json({ error: lock.message, retryAfterSec: lock.retryAfterSec });
    }

    const pin = String(req.body?.pin || '').trim();
    const expectedRole = String(req.body?.requireRole || '').trim();
    const expectedAdmin = String(room.adminPin || '1234');
    const expectedUser = String(room.userPin || '');

    if (pin && safeEqualString(pin, expectedAdmin)) {
      clearPinFailures(clientIp, slug);
      return res.json({ ok: true, role: 'admin' });
    }

    if (expectedRole !== 'admin') {
      if (!expectedUser) {
        return res.json({ ok: true, role: 'user' });
      }
      if (pin && safeEqualString(pin, expectedUser)) {
        clearPinFailures(clientIp, slug);
        return res.json({ ok: true, role: 'user' });
      }
    }

    const fail = await registerPinFailure(clientIp, slug);
    return res.status(fail.status).json({ error: fail.message });
  } catch (err) {
    console.error('Error verificando PIN de sala:', err.message);
    return res.status(500).json({ error: 'No se pudo verificar el PIN' });
  }
});

// Controles de pantalla del local (siguiente canción: salto manual requiere PIN de admin)
app.post('/api/screen/next', async (req, res) => {
  try {
    const roomSlug = normalizeSlug(req.body?.room || req.query.room) || 'astralx';
    const queue = await getRoomQueueOrThrow(roomSlug);
    if (!queue) return res.status(404).json({ error: 'Sala no encontrada' });

    const isManual = req.body?.manual === true || String(req.body?.reason || '') === 'manual';
    if (isManual) {
      req.params = { ...(req.params || {}), slug: roomSlug };
      const authorized = await authorizeAdmin(req, res, { allowPinDirect: true });
      if (!authorized) return;
    } else {
      const expectedQueueId = sanitizeText(req.body?.expectedQueueId || '', 128);
      if (!expectedQueueId || !queue.nowPlaying || queue.nowPlaying.queueId !== expectedQueueId) {
        return res.json({ ok: true, nowPlaying: queue.nowPlaying, skipped: false });
      }
      const reason = String(req.body?.reason || '').trim();
      const elapsedMs = Date.now() - Number(queue.nowPlaying.startedAt || 0);
      if (reason !== 'error' && elapsedMs < 5000) {
        return res.json({ ok: true, nowPlaying: queue.nowPlaying, skipped: false });
      }
    }

    const next = queue.skipCurrent();
    res.json({ ok: true, nowPlaying: next });
  } catch (err) {
    console.error('Error avanzando canción:', err.message);
    res.status(500).json({ error: 'No se pudo avanzar a la siguiente canción' });
  }
});

// WebSockets por sala: sincronización en tiempo real + heartbeat
function broadcastToRoom(roomSlug, payload) {
  const target = normalizeSlug(roomSlug) || 'astralx';
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.roomSlug === target) {
      try {
        client.send(msg);
      } catch (_) {}
    }
  }
}

function broadcastEventToRoom(roomSlug, event, data) {
  broadcastToRoom(roomSlug, { type: 'event', event, data });
}

const wsHeartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch (_) {}
  }
}, 30000);
wsHeartbeat.unref();

wss.on('close', () => {
  clearInterval(wsHeartbeat);
});

wss.on('connection', async (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('error', () => {});

  let roomSlug = 'astralx';
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    roomSlug = normalizeSlug(parsedUrl.searchParams.get('room')) || 'astralx';
  } catch (_) {}

  ws.roomSlug = roomSlug;

  try {
    const queue = await getRoomQueueOrThrow(roomSlug);
    if (ws.readyState !== 1) return;
    if (!queue) {
      ws.send(JSON.stringify({ type: 'error', error: 'Sala no encontrada' }));
      return;
    }
    ws.send(
      JSON.stringify({
        type: 'state',
        data: { ...queue.getState({ includeTheme: true }), pey: peyService.getModeInfo() }
      })
    );
  } catch (_) {}
});

async function startServer() {
  try {
    const dbOk = await db.initDb();
    await getRoomQueueOrThrow('astralx');
    server.listen(PORT, () => {
      const info = peyService.getModeInfo();
      console.log(`🎵 RokoPay activo en http://localhost:${PORT}`);
      console.log(`📺 Pantalla del local: http://localhost:${PORT}/screen`);
      console.log(`🗄️  Base de datos Neon: ${dbOk ? 'CONECTADA' : 'MEMORIA (sin DATABASE_URL)'}`);
      console.log(`💳 Modo Pey/CoDi: ${info.mode.toUpperCase()}`);
    });
  } catch (err) {
    console.error('Error iniciando servidor:', err.message);
    process.exit(1);
  }
}

startServer();
