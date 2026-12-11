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
  broadcastEvent('payment_confirmed', { orderId: order.id, song: added });
  return added;
}

// Webhook de Pey requiere rawBody ANTES de express.json() para verificar firma Standard Webhooks
app.post('/api/webhooks/pey', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const rawBody = req.body.toString('utf8');
    const { duplicate, event } = peyService.verifyWebhook(rawBody, req.headers);

    if (duplicate) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    const eventType = event?.type || event?.event || '';
    const payload = event?.data || event;

    if (eventType === 'codi.qr.payment_received' || payload?.codiQrId) {
      const codiQrId = payload.codiQrId || payload.id;
      const result = peyService.markOrderPaid(codiQrId, payload.transactionId);

      if (result) {
        enqueueOrderIfNeeded(result.order, payload.amount);
      }
    } else if (eventType === 'codi.pn.payment_received' && payload?.transactionId) {
      const result = peyService.markOrderPaid(payload.transactionId, payload.transactionId);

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

app.use(express.json());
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

app.get('/api/catalog', (req, res) => {
  const q = req.query.q || '';
  res.json({
    songs: rokoQueue.getCatalog(q),
    pricing: PRICING
  });
});

// Buscador real en YouTube
app.get('/api/youtube/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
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
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const host = req.headers['x-forwarded-host'] || req.get('host');
    const targetUrl = req.query.url || `${protocol}://${host}/`;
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

async function resolveSongTrack({ songId, customTitle, customArtist, bodyTitle, bodyArtist, bodyYoutubeId }) {
  const song = rokoQueue.findSong(songId);
  const rawInput = String(song?.title || customTitle || bodyTitle || '').trim();
  if (!rawInput) return null;

  let title = rawInput.slice(0, 60);
  let artist = String(song?.artist || customArtist || bodyArtist || '').slice(0, 50);
  let youtubeId =
    extractYouTubeId(bodyYoutubeId) ||
    extractYouTubeId(rawInput) ||
    song?.youtubeId ||
    null;

  // Si pegaron un enlace directo de YouTube en customTitle, obtener su título y canal reales
  if (youtubeId && (extractYouTubeId(rawInput) || /^https?:\/\//i.test(rawInput))) {
    const meta = await fetchYouTubeMeta(youtubeId);
    title = meta.title.slice(0, 60);
    if (!artist || artist === 'Pedido especial') artist = meta.artist.slice(0, 50);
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
    songId: song?.id || songId || (youtubeId ? `yt-${youtubeId}` : `custom-${Date.now()}`),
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
      youtubeId: bodyYoutubeId
    } = req.body || {};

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

    const plan = PRICING[tier] || PRICING.normal;

    const order = await peyService.createCodiQr({
      amount: plan.amount,
      concept: `RokoPay: ${track.title}`.slice(0, 40),
      metadata: {
        songId: track.songId,
        title: track.title,
        artist: track.artist,
        youtubeId: track.youtubeId,
        coverColor: track.coverColor,
        requestedBy: String(requestedBy || 'Anónimo').slice(0, 24),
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
    res.status(500).json({ error: err.message });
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
      phoneNumber
    } = req.body || {};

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

    const plan = PRICING[tier] || PRICING.normal;

    const order = await peyService.createCodiPush({
      amount: plan.amount,
      phoneNumber,
      concept: `RokoPay: ${track.title}`.slice(0, 40),
      metadata: {
        songId: track.songId,
        title: track.title,
        artist: track.artist,
        youtubeId: track.youtubeId,
        coverColor: track.coverColor,
        requestedBy: String(requestedBy || 'Anónimo').slice(0, 24),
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
    res.status(400).json({ error: err.message });
  }
});

// Polling de respaldo: consulta si el QR CoDi ya fue pagado
app.get('/api/codi/status/:id', async (req, res) => {
  try {
    const order = await peyService.checkQrStatus(req.params.id);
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
    res.status(500).json({ error: err.message });
  }
});

// Simular pago en Modo Demo (solo disponible cuando peyService.isDemoMode === true)
app.post('/api/codi/demo-pay/:id', (req, res) => {
  if (!peyService.isDemoMode) {
    return res.status(403).json({ error: 'Simulación deshabilitada en modo producción' });
  }
  const result = peyService.markOrderPaid(req.params.id, `demo_tx_${Date.now()}`);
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

// WebSockets: sincronización en tiempo real
function broadcast(payload) {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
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
  ws.send(
    JSON.stringify({
      type: 'state',
      data: { ...rokoQueue.getState(), pey: peyService.getModeInfo() }
    })
  );
});

server.listen(PORT, () => {
  const info = peyService.getModeInfo();
  console.log(`🎵 RokoPay activo en http://localhost:${PORT}`);
  console.log(`📺 Pantalla del local: http://localhost:${PORT}/screen`);
  console.log(`💳 Modo Pey/CoDi: ${info.mode.toUpperCase()}`);
});
