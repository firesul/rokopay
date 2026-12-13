require('dotenv').config();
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
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const roomManager = new RoomManager();
const peyService = new PeyService();
const subscribedRooms = new Set();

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
  order.enqueued = true;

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

    if (eventType === 'codi.qr.payment_received' || payload?.codiQrId) {
      const codiQrId = payload.codiQrId || payload.id;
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
      ...queue.getState(),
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
  const q = sanitizeText(req.query.q, 220);
  const queue = await getRoomQueueOrThrow(req.query.room || 'astralx');
  if (!queue) return res.status(404).json({ error: 'Sala no encontrada' });
  res.json({
    songs: queue.getCatalog(q),
    pricing: queue.pricing
  });
});

// API Multi-Salas
app.get('/api/rooms', async (req, res) => {
  try {
    const rooms = db.isDbEnabled()
      ? await db.listRooms()
      : [
          {
            slug: 'astralx',
            name: 'RokoPay · AstralX',
            venueType: 'Sala Principal',
            normalPrice: 0.01,
            vipPrice: 0.05,
            totalRevenue: 0,
            totalSongsPaid: 0
          }
        ];
    res.json({ rooms, dbEnabled: db.isDbEnabled() });
  } catch (err) {
    res.status(500).json({ error: 'Error listando salas' });
  }
});

app.post('/api/rooms', async (req, res) => {
  try {
    const name = sanitizeText(req.body?.name, 48);
    const venueType = sanitizeText(req.body?.venueType || 'Cafetería / Bar', 32) || 'Cafetería / Bar';
    const rawSlug = sanitizeText(req.body?.slug || name, 40);
    const slug = normalizeSlug(rawSlug);
    const normalPrice = Number(req.body?.normalPrice ?? 0.01);
    const vipPrice = Number(req.body?.vipPrice ?? 0.05);
    const adminPin = sanitizeText(req.body?.adminPin || '1234', 12);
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
      return res.status(400).json({ error: 'El PIN de dueño debe tener de 4 a 8 dígitos' });
    }

    if (db.isDbEnabled()) {
      const existing = await db.getRoom(slug);
      if (existing) {
        return res.status(409).json({ error: `Ya existe una sala con el enlace /s/${slug}` });
      }
      const created = await db.createRoom({ slug, name, venueType, normalPrice, vipPrice, adminPin, theme });
      const q = roomManager.createInMemoryQueue(created);
      ensureRoomSubscription(q);
      return res.status(201).json({ room: created });
    }

    if (roomManager.rooms.has(slug)) {
      return res.status(409).json({ error: `Ya existe una sala con el enlace /s/${slug}` });
    }
    const created = { slug, name, venueType, normalPrice, vipPrice, theme: normalizeTheme(theme) };
    const q = roomManager.createInMemoryQueue(created);
    ensureRoomSubscription(q);
    return res.status(201).json({ room: created });
  } catch (err) {
    console.error('Error creando sala:', err.message);
    return res.status(500).json({ error: 'No se pudo crear la sala' });
  }
});

async function authorizeAdmin(req, res) {
  const slug = normalizeSlug(req.params.slug) || 'astralx';
  const pin = sanitizeText(req.headers['x-admin-pin'] || req.query.pin || req.body?.pin, 16);
  if (db.isDbEnabled()) {
    const room = await db.getRoom(slug);
    if (!room) {
      res.status(404).json({ error: 'Sala no encontrada' });
      return null;
    }
    if (pin !== room.adminPin) {
      res.status(401).json({ error: 'PIN incorrecto' });
      return null;
    }
    return room;
  }
  if (pin !== '1234') {
    res.status(401).json({ error: 'PIN incorrecto' });
    return null;
  }
  return { slug, name: 'RokoPay · AstralX', normalPrice: 0.01, vipPrice: 0.05 };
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
      liveState: queue.getState(),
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
    const normalPrice = Number(req.body?.normalPrice);
    const vipPrice = Number(req.body?.vipPrice);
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
    const room = await authorizeAdmin(req, res);
    if (!room) return;
    const queue = await getRoomQueueOrThrow(room.slug);
    const nextTheme = normalizeTheme({ ...queue.theme, ...(req.body?.theme || req.body || {}) });
    if (db.isDbEnabled()) {
      await db.updateRoomTheme(room.slug, nextTheme);
    }
    queue.updateTheme(nextTheme);
    res.json({ ok: true, theme: nextTheme });
  } catch (err) {
    console.error('Error actualizando tema:', err.message);
    res.status(500).json({ error: 'No se pudo actualizar el tema de la sala' });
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
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.get('host');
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
});

// Controles de pantalla del local (siguiente canción)
app.post('/api/screen/next', async (req, res) => {
  const roomSlug = normalizeSlug(req.body?.room || req.query.room) || 'astralx';
  const queue = await getRoomQueueOrThrow(roomSlug);
  if (!queue) return res.status(404).json({ error: 'Sala no encontrada' });
  const next = queue.skipCurrent();
  res.json({ ok: true, nowPlaying: next });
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
    if (!queue) {
      ws.send(JSON.stringify({ type: 'error', error: 'Sala no encontrada' }));
      return;
    }
    ws.send(
      JSON.stringify({
        type: 'state',
        data: { ...queue.getState(), pey: peyService.getModeInfo() }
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
