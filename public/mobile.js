let selectedTier = 'normal';
let currentOrderId = null;
let currentPendingSong = null;
let pollTimer = null;
let searchTimer = null;
let isDemoMode = true;

const HISTORY_KEY = 'rokopay_history_v1';

const songListEl = document.getElementById('songList');
const listSectionLabelEl = document.getElementById('listSectionLabel');
const searchInputEl = document.getElementById('searchInput');
const requestedByEl = document.getElementById('requestedBy');
const modeBadgeEl = document.getElementById('modeBadge');
const nowPlayingTitleEl = document.getElementById('nowPlayingTitle');
const nowPlayingMetaEl = document.getElementById('nowPlayingMeta');

const paymentModal = document.getElementById('paymentModal');
const modalSongTitle = document.getElementById('modalSongTitle');
const modalAmount = document.getElementById('modalAmount');
const modalQrImg = document.getElementById('modalQrImg');
const modalRef = document.getElementById('modalRef');
const modalStatus = document.getElementById('modalStatus');
const demoPayBtn = document.getElementById('demoPayBtn');
const closeModalBtn = document.getElementById('closeModalBtn');
const pushPhoneInput = document.getElementById('pushPhoneInput');
const sendPushBtn = document.getElementById('sendPushBtn');

// Selector de prioridad
document.querySelectorAll('.tier-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tier-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTier = btn.dataset.tier;
  });
});

function getLocalHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveToLocalHistory(song) {
  if (!song || !song.title) return;
  const youtubeId = song.youtubeId || '';
  const thumbnail =
    song.thumbnail ||
    (youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : '');
  const entry = {
    id: song.id || (youtubeId ? `yt-${youtubeId}` : `custom-${Date.now()}`),
    youtubeId,
    title: song.title,
    artist: song.artist || 'YouTube',
    duration: song.duration || '',
    thumbnail
  };

  const prev = getLocalHistory().filter(
    (item) => !(youtubeId && item.youtubeId === youtubeId) && item.title !== entry.title
  );
  const next = [entry, ...prev].slice(0, 20);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch (_) {}
}

function renderSkeletonList() {
  songListEl.innerHTML = Array.from({ length: 4 })
    .map(
      () => `
      <div class="skeleton-row" aria-hidden="true">
        <div class="skeleton skeleton-thumb"></div>
        <div class="skeleton-lines">
          <div class="skeleton skeleton-line" style="width: 66%;"></div>
          <div class="skeleton skeleton-line sm" style="width: 40%;"></div>
        </div>
        <div class="skeleton skeleton-btn"></div>
      </div>`
    )
    .join('');
}

function renderHistory() {
  const history = getLocalHistory();
  if (listSectionLabelEl) {
    listSectionLabelEl.textContent = 'Tu historial de pedidos';
  }
  if (!history.length) {
    songListEl.innerHTML = `
      <div style="padding:20px 14px; text-align:center; color:var(--muted); font-size:0.9rem;">
        Busca cualquier canción en YouTube arriba para pedirla con CoDi. Tus pedidos recientes aparecerán aquí.
      </div>`;
    return;
  }
  renderSongs(history);
}

async function searchYouTubeSongs(query) {
  const q = query.trim();
  if (!q) {
    renderHistory();
    return;
  }

  if (listSectionLabelEl) {
    listSectionLabelEl.textContent = 'Resultados de YouTube';
  }
  renderSkeletonList();

  try {
    const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (searchInputEl.value.trim() !== q) return;
    renderSongs(data.songs || []);
  } catch (_) {
    songListEl.innerHTML = `
      <div style="padding:18px 14px; text-align:center; color:var(--muted); font-size:0.9rem;">
        No se pudo buscar en YouTube en este momento. Intenta de nuevo.
      </div>`;
  }
}

let currentDisplayedSongs = [];

function renderSongs(songs) {
  currentDisplayedSongs = songs;
  if (!songs.length) {
    songListEl.innerHTML = `
      <div style="padding:18px 14px; text-align:center; color:var(--muted); font-size:0.9rem;">
        No encontramos canciones con esa búsqueda.
      </div>`;
    return;
  }

  songListEl.innerHTML = songs
    .map((s, idx) => {
      const thumbUrl =
        s.thumbnail ||
        (s.youtubeId ? `https://i.ytimg.com/vi/${s.youtubeId}/hqdefault.jpg` : '/assets/rokopay-logo.png');
      const meta = [s.artist, s.duration].filter(Boolean).join(' · ');
      return `
      <div class="song-item">
        <img class="song-thumb" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" />
        <div class="song-info">
          <div class="song-title">${escapeHtml(s.title)}</div>
          <div class="song-artist">${escapeHtml(meta)}</div>
        </div>
        <button class="btn btn-primary" style="padding:8px 14px; font-size:0.85rem;" onclick="requestDisplayedSong(${idx})">
          Pedir
        </button>
      </div>`;
    })
    .join('');
}

window.requestDisplayedSong = async function (index) {
  const song = currentDisplayedSongs[index];
  if (!song) return;
  await createCodiOrder({
    songId: song.id,
    title: song.title,
    artist: song.artist,
    youtubeId: song.youtubeId,
    duration: song.duration,
    thumbnail: song.thumbnail
  });
};

document.getElementById('customOrderBtn').addEventListener('click', async () => {
  const customTitle = document.getElementById('customTitle').value.trim();
  const customArtist = document.getElementById('customArtist').value.trim();
  if (!customTitle) {
    alert('Escribe el nombre de la canción');
    return;
  }
  await createCodiOrder({ customTitle, customArtist, title: customTitle, artist: customArtist || 'Pedido especial' });
});

async function createCodiOrder({ songId, customTitle, customArtist, title, artist, youtubeId, duration, thumbnail }) {
  const requestedBy = requestedByEl.value.trim() || 'Anónimo';
  const res = await fetch('/api/codi/qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      songId,
      customTitle,
      customArtist,
      title,
      artist,
      youtubeId,
      tier: selectedTier,
      requestedBy
    })
  });

  const data = await res.json();
  if (!res.ok) {
    alert(data.error || 'No se pudo generar el cobro CoDi');
    return;
  }

  currentOrderId = data.id;
  const resolvedYtId = youtubeId || data.youtubeId || '';
  const resolvedTitle = data.title || title || data.concept;
  const resolvedArtist = data.artist || artist || 'YouTube';
  currentPendingSong = {
    id: songId,
    title: resolvedTitle,
    artist: resolvedArtist,
    youtubeId: resolvedYtId,
    duration,
    thumbnail: thumbnail || (resolvedYtId ? `https://i.ytimg.com/vi/${resolvedYtId}/hqdefault.jpg` : ''),
    customTitle,
    customArtist
  };

  modalSongTitle.textContent = resolvedTitle;
  modalAmount.textContent = `$${Number(data.amount).toFixed(2)} MXN`;
  modalQrImg.src = data.qrImage;
  modalRef.textContent = `Referencia ${data.numRef} (${data.mode === 'live' ? 'CoDi Banxico' : 'Demo'})`;
  modalStatus.textContent = 'Esperando pago CoDi...';
  modalStatus.style.color = 'var(--cyan)';
  demoPayBtn.style.display = data.mode === 'demo' ? 'inline-flex' : 'none';
  demoPayBtn.disabled = false;
  if (sendPushBtn) sendPushBtn.disabled = false;

  paymentModal.classList.add('open');
  startPollingStatus(data.id);
}

if (sendPushBtn) {
  sendPushBtn.addEventListener('click', async () => {
    if (!currentPendingSong) return;
    const phone = (pushPhoneInput?.value || '').replace(/\D/g, '');
    if (!/^\d{10}$/.test(phone)) {
      alert('Ingresa tu número celular de 10 dígitos');
      return;
    }

    sendPushBtn.disabled = true;
    modalStatus.textContent = 'Enviando notificación CoDi a tu celular...';
    modalStatus.style.color = 'var(--gold)';

    try {
      const requestedBy = requestedByEl.value.trim() || 'Anónimo';
      const res = await fetch('/api/codi/pn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          songId: currentPendingSong.id,
          customTitle: currentPendingSong.customTitle,
          customArtist: currentPendingSong.customArtist,
          title: currentPendingSong.title,
          artist: currentPendingSong.artist,
          youtubeId: currentPendingSong.youtubeId,
          tier: selectedTier,
          requestedBy,
          phoneNumber: phone
        })
      });
      const data = await res.json();
      if (!res.ok) {
        modalStatus.textContent = data.error || 'No se pudo enviar la notificación CoDi';
        modalStatus.style.color = 'var(--accent)';
        sendPushBtn.disabled = false;
        return;
      }

      currentOrderId = data.id;
      modalRef.textContent = `Notificación CoDi enviada al ${phone} (Ref. ${data.numRef})`;
      modalStatus.textContent = 'Revisa la notificación de tu banco y autoriza el pago.';
      modalStatus.style.color = 'var(--cyan)';
      startPollingStatus(data.id);
    } catch (_) {
      modalStatus.textContent = 'Error de conexión al enviar notificación CoDi';
      modalStatus.style.color = 'var(--accent)';
      sendPushBtn.disabled = false;
    }
  });
}

// Polling de respaldo conservador (cada 6s, máx 20 intentos) para cuidar cuota API; WebSocket avisa al instante
function startPollingStatus(orderId) {
  if (pollTimer) clearInterval(pollTimer);
  let attempts = 0;
  pollTimer = setInterval(async () => {
    attempts += 1;
    if (attempts > 20) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    try {
      const res = await fetch(`/api/codi/status/${encodeURIComponent(orderId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.status === 'PAID') {
        handleOrderPaid();
      }
    } catch (_) {}
  }, 6000);
}

function handleOrderPaid() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (currentPendingSong) {
    saveToLocalHistory(currentPendingSong);
    currentPendingSong = null;
    if (!searchInputEl.value.trim()) {
      renderHistory();
    }
  }
  modalStatus.textContent = 'Pago CoDi confirmado. Tu canción ya está en la pantalla.';
  modalStatus.style.color = '#10b981';
  demoPayBtn.style.display = 'none';
}

demoPayBtn.addEventListener('click', async () => {
  if (!currentOrderId) return;
  demoPayBtn.disabled = true;
  const res = await fetch(`/api/codi/demo-pay/${encodeURIComponent(currentOrderId)}`, {
    method: 'POST'
  });
  if (res.ok) {
    handleOrderPaid();
  } else {
    demoPayBtn.disabled = false;
  }
});

closeModalBtn.addEventListener('click', () => {
  paymentModal.classList.remove('open');
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
});

searchInputEl.addEventListener('input', (e) => {
  const q = e.target.value;
  if (searchTimer) clearTimeout(searchTimer);
  if (!q.trim()) {
    renderHistory();
    return;
  }
  searchTimer = setTimeout(() => {
    searchYouTubeSongs(q);
  }, 420);
});

// WebSocket en vivo
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}`);

  ws.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.type === 'state') {
      updateStateUI(msg.data);
    } else if (msg.type === 'event' && msg.event === 'payment_confirmed') {
      if (msg.data?.orderId && msg.data.orderId === currentOrderId) {
        handleOrderPaid();
      }
    }
  };

  ws.onclose = () => setTimeout(connectWS, 2000);
}

function updateStateUI(state) {
  if (state.pey) {
    isDemoMode = state.pey.mode === 'demo';
    modeBadgeEl.textContent = isDemoMode ? 'Modo Demo' : 'CoDi En Vivo';
    modeBadgeEl.className = `badge ${isDemoMode ? 'badge-demo' : 'badge-live'}`;
  }

  if (state.nowPlaying) {
    nowPlayingTitleEl.textContent = `${state.nowPlaying.title}, ${state.nowPlaying.artist}`;
    nowPlayingMetaEl.textContent = `Pedida por ${state.nowPlaying.requestedBy}. En cola: ${state.queue.length}`;
  } else {
    nowPlayingTitleEl.textContent = 'Sin música en reproducción';
    nowPlayingMetaEl.textContent = `En cola: ${state.queue.length} canciones`;
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

renderHistory();
connectWS();
