require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const { RokoQueue, PRICING } = require('./src/queue');
const { PeyService } = require('./src/pey');
const { searchYouTube, extractYouTubeId, fetchYouTubeMeta, parseExternalMusicUrl } = require('./src/youtube');

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const rokoQueue = new RokoQueue();
const peyService = new PeyService();

function sanitizeText(value, maxLen = 220) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function isValidOrderId(id) {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 128 &&
    !/[\u0000-\u001F\u007F]/.test(id)
  );
}

function resolveTier(rawTier) {
  const tier = rawTier === undefined ? 'normal' : rawTier;
  if (typeof tier !== 'string' || !Object.prototype.hasOwnProperty.call(PRICING, tier)) {
    return null;
  }
  return PRICING[tier];
}

function extractWebhookMetadata(payload) {
  const raw = payload?.metadata?.externalMetadata ?? payload?.metadata ?? null;
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }
  return typeof raw === 'object' ? raw : null;
}

function hasRecoverableSongMeta(meta) {
  return Boolean(meta && (meta.title || meta.youtubeId || meta.songId));
}

function enqueueOrderIfNeeded(order, amountOverride) {
  if (!order || order.enqueued) return null;
  order.enqueued = true;
  const meta = order.metadata || {};
  const added = rokoQueue.enqueuePaidSong({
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
  if (added) {
    broadcastEvent('payment_confirmed', { orderId: order.id, song: added });
  }
  return added;
}

// Webhook de Pey requiere rawBody ANTES de express.json() para verificar firma Standard Webhooks
app.post('/api/webhooks/pey', express.raw({ type: 'application/json', limit: '64kb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body)) {
    return res.status(400).json({ error: 'Invalid webhook payload' });
  }

  try {
    const rawBody = req.body.toString('utf8');
    if (!rawBody.trim()) {
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }

    const { duplicate, event } = peyService.verifyWebhook(rawBody, req.headers);

    if (duplicate) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    const eventType = event?.type || event?.event || '';
    const payload = event?.data || event;

    if (eventType === 'codi.qr.payment_received' || payload?.codiQrId) {
      const codiQrId = payload?.codiQrId || payload?.id;
      if (codiQrId) {
        let result = peyService.markOrderPaid(codiQrId, payload.transactionId);

        if (!result) {
          const recoveredMeta = extractWebhookMetadata(payload);
          if (hasRecoverableSongMeta(recoveredMeta)) {
            result = peyService.recoverPaidOrder({
              id: codiQrId,
              type: 'qr',
              transactionId: payload.transactionId || codiQrId,
              amount: payload.amount,
              metadata: recoveredMeta
            });
          }
        }

        if (result) {
          enqueueOrderIfNeeded(result.order, payload.amount);
        }
      }
    } else if (eventType === 'codi.pn.payment_received' && (payload?.transactionId || payload?.id)) {
      const pnId = payload.transactionId || payload.id;
      let result = peyService.markOrderPaid(pnId, payload.transactionId || pnId);
      if (!result && payload.id && payload.id !== pnId) {
        result = peyService.markOrderPaid(payload.id, payload.transactionId || payload.id);
      }

      if (!result) {
        const recoveredMeta = extractWebhookMetadata(payload);
        if (hasRecoverableSongMeta(recoveredMeta)) {
          result = peyService.recoverPaidOrder({
            id: pnId,
            type: 'pn',
            transactionId: payload.transactionId || pnId,
            amount: payload.amount,
            metadata: recoveredMeta
          });
        }
      }

      if (result) {
        enqueueOrderIfNeeded(result.order, payload.amount);
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook Pey inválido:', err.message);
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }
});

app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Rutas de vistas principales
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/screen', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'screen.html'));
});

// Estado inicial y catálogo
app.get('/api/state', (req, res) => {
  res.json({
    ...rokoQueue.getState(),
    pey: peyService.getModeInfo()
  });
});

app.get('/api/ping', (req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

app.get('/api/catalog', (req, res) => {
  const q = sanitizeText(req.query.q, 220);
  res.json({
    songs: rokoQueue.getCatalog(q),
    pricing: PRICING
  });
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

// QR dinámico para que /screen muestre el enlace hacia la vista móvil /
app.get('/api/room-qr', async (req, res) => {
  try {
    let targetUrl;
    const rawQueryUrl = req.query.url;
    if (rawQueryUrl !== undefined && String(rawQueryUrl).trim() !== '') {
      const candidate = String(rawQueryUrl).trim();
      if (candidate.length > 500 || /[\u0000-\u001F\u007F]/.test(candidate)) {
        return res.status(400).json({ error: 'URL inválida' });
      }
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return res.status(400).json({ error: 'URL inválida' });
        }
        targetUrl = parsed.toString();
      } catch (_) {
        return res.status(400).json({ error: 'URL inválida' });
      }
    } else {
      const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const protocol = rawProto === 'https' ? 'https' : 'http';
      const host = sanitizeText(
        String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`).split(',')[0],
        200
      );
      targetUrl = `${protocol}://${host}/`;
    }

    const qrDataUrl = await QRCode.toDataURL(targetUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#0b0b14', light: '#ffffff' }
    });
    res.json({ url: targetUrl, qrImage: qrDataUrl });
  } catch (err) {
    res.status(500).json({ error: 'No se pudo generar el código QR' });
  }
});

async function resolveSongTrack({ songId, customTitle, customArtist, bodyTitle, bodyArtist, bodyYoutubeId }) {
  const cleanSongId = sanitizeText(songId, 128);
  const song = rokoQueue.findSong(cleanSongId);
  const rawInput = sanitizeText(song?.title || customTitle || bodyTitle, 220);
  if (!rawInput) return null;

  let title = rawInput.slice(0, 60);
  let artist = sanitizeText(song?.artist || customArtist || bodyArtist, 50);
  let youtubeId =
    extractYouTubeId(sanitizeText(bodyYoutubeId, 220)) ||
    extractYouTubeId(rawInput) ||
    song?.youtubeId ||
    null;

  // Si pegaron un enlace directo de YouTube en customTitle, obtener su título y canal reales
  if (youtubeId && (extractYouTubeId(rawInput) || /^https?:\/\//i.test(rawInput))) {
    const meta = await fetchYouTubeMeta(youtubeId);
    title = sanitizeText(meta.title, 60) || title;
    if (!artist || artist === 'Pedido especial') artist = sanitizeText(meta.artist, 50);
  }

  // Si es enlace de Spotify/otra plataforma o texto sin youtubeId, buscar automáticamente en YouTube
  if (!youtubeId) {
    try {
      const isExtLink = Boolean(parseExternalMusicUrl(rawInput));
      const searchTerm = isExtLink ? rawInput : [rawInput, artist !== 'Pedido especial' ? artist : ''].filter(Boolean).join(' ');
      const results = await searchYouTube(searchTerm);
      if (results.length > 0) {
        youtubeId = results[0].youtubeId;
        if (isExtLink) {
          title = sanitizeText(results[0].title, 60) || title;
          artist = sanitizeText(results[0].artist, 50);
        } else if (!artist || artist === 'Pedido especial') {
          artist = sanitizeText(results[0].artist, 50);
        }
      }
    } catch (err) {
      console.error('Error resolviendo canción personalizada en YouTube:', err.message);
    }
  }

  return {
    songId: song?.id || cleanSongId || (youtubeId ? `yt-${youtubeId}` : `custom-${Date.now()}`),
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
      tier,
      requestedBy = 'Anónimo',
      customTitle,
      customArtist,
      title: bodyTitle,
      artist: bodyArtist,
      youtubeId: bodyYoutubeId
    } = req.body || {};

    const plan = resolveTier(tier);
    if (!plan) {
      return res.status(400).json({ error: 'Nivel de prioridad inválido' });
    }

    const track = await resolveSongTrack({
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

    const cleanRequester = sanitizeText(requestedBy, 24) || 'Anónimo';

    const order = await peyService.createCodiQr({
      amount: plan.amount,
      concept: `RokoPay: ${track.title}`.slice(0, 40),
      metadata: {
        songId: track.songId,
        title: track.title,
        artist: track.artist,
        youtubeId: track.youtubeId,
        coverColor: track.coverColor,
        requestedBy: cleanRequester,
        priority: plan.priority,
        room: 'astralx'
      }
    });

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
    const status = Number.isInteger(err.statusCode) ? err.statusCode : 502;
    res.status(status).json({ error: err.message || 'No se pudo generar el QR CoDi' });
  }
});

// Crear cobro por Notificación Push CoDi (10 dígitos) vía API de Pey
app.post('/api/codi/pn', async (req, res) => {
  try {
    const {
      songId,
      tier,
      requestedBy = 'Anónimo',
      customTitle,
      customArtist,
      title: bodyTitle,
      artist: bodyArtist,
      youtubeId: bodyYoutubeId,
      phoneNumber
    } = req.body || {};

    const plan = resolveTier(tier);
    if (!plan) {
      return res.status(400).json({ error: 'Nivel de prioridad inválido' });
    }

    const cleanPhone = String(phoneNumber ?? '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Ingresa un número celular válido de 10 dígitos' });
    }

    const track = await resolveSongTrack({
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

    const cleanRequester = sanitizeText(requestedBy, 24) || 'Anónimo';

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
        requestedBy: cleanRequester,
        priority: plan.priority,
        room: 'astralx'
      }
    });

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
    const status = Number.isInteger(err.statusCode) ? err.statusCode : 502;
    res.status(status).json({ error: err.message || 'No se pudo enviar la notificación CoDi' });
  }
});

// Polling de respaldo: consulta si el QR CoDi ya fue pagado
app.get('/api/codi/status/:id', async (req, res) => {
  const orderId = String(req.params.id || '').trim();
  if (!isValidOrderId(orderId)) {
    return res.status(400).json({ error: 'ID de cobro inválido' });
  }

  try {
    const order = await peyService.checkQrStatus(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Cobro no encontrado' });
    }

    if (order.status === 'PAID') {
      enqueueOrderIfNeeded(order);
    }

    res.json({
      id: order.id,
      status: order.status,
      transactionId: order.transactionId || null,
      mode: order.mode
    });
  } catch (err) {
    const status = Number.isInteger(err.statusCode) ? err.statusCode : 502;
    res.status(status).json({ error: err.message || 'Error consultando estado del cobro' });
  }
});

// Simular pago en Modo Demo (solo disponible cuando peyService.isDemoMode === true)
app.post('/api/codi/demo-pay/:id', (req, res) => {
  if (!peyService.isDemoMode) {
    return res.status(403).json({ error: 'Simulación deshabilitada en modo producción' });
  }
  const orderId = String(req.params.id || '').trim();
  if (!isValidOrderId(orderId)) {
    return res.status(400).json({ error: 'ID de cobro inválido' });
  }
  const result = peyService.markOrderPaid(orderId, `demo_tx_${Date.now()}`);
  if (!result) {
    return res.status(404).json({ error: 'Cobro demo no encontrado' });
  }
  const { order } = result;
  enqueueOrderIfNeeded(order);
  res.json({ ok: true, status: 'PAID', transactionId: order.transactionId });
});

// Controles de pantalla del local (siguiente canción)
app.post('/api/screen/next', (req, res) => {
  const next = rokoQueue.skipCurrent();
  res.json({ ok: true, nowPlaying: next });
});

// Manejo limpio de JSON inválido y payloads demasiado grandes
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Solicitud demasiado grande' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'JSON inválido' });
  }
  if (err) {
    console.error('Error HTTP no controlado:', err.message);
    return res.status(500).json({ error: 'Error interno del servidor' });
  }
  return next();
});

// WebSockets: sincronización en tiempo real + heartbeat y limpieza de sockets muertos
function broadcast(payload) {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      try {
        client.send(msg);
      } catch (_) {
        try {
          client.terminate();
        } catch (_) {}
      }
    }
  }
}

function broadcastEvent(event, data) {
  broadcast({ type: 'event', event, data });
}

rokoQueue.subscribe((state) => {
  broadcast({ type: 'state', data: state });
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('error', () => {});

  try {
    ws.send(
      JSON.stringify({
        type: 'state',
        data: { ...rokoQueue.getState(), pey: peyService.getModeInfo() }
      })
    );
  } catch (_) {}
});

const wsHeartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate();
      continue;
    }
    client.isAlive = false;
    try {
      client.ping();
    } catch (_) {
      try {
        client.terminate();
      } catch (_) {}
    }
  }
}, 30000);
wsHeartbeat.unref();

wss.on('close', () => {
  clearInterval(wsHeartbeat);
});

server.listen(PORT, () => {
  const info = peyService.getModeInfo();
  console.log(`🎵 RokoPay activo en http://localhost:${PORT}`);
  console.log(`📺 Pantalla del local: http://localhost:${PORT}/screen`);
  console.log(`💳 Modo Pey/CoDi: ${info.mode.toUpperCase()}`);
});
