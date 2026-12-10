let selectedTier = 'normal';
let currentOrderId = null;
let pollTimer = null;
let isDemoMode = true;

const songListEl = document.getElementById('songList');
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

// Selector de prioridad
document.querySelectorAll('.tier-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tier-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTier = btn.dataset.tier;
  });
});

async function loadCatalog(query = '') {
  const res = await fetch(`/api/catalog?q=${encodeURIComponent(query)}`);
  const data = await res.json();
  renderCatalog(data.songs || []);
}

function renderCatalog(songs) {
  if (!songs.length) {
    songListEl.innerHTML = `<div class="card" style="text-align:center; color:var(--muted);">No encontramos canciones con esa búsqueda.</div>`;
    return;
  }

  songListEl.innerHTML = songs
    .map(
      (s) => `
    <div class="song-item">
      <div class="song-info">
        <div class="song-title">${escapeHtml(s.title)}</div>
        <div class="song-artist">${escapeHtml(s.artist)}, ${escapeHtml(s.genre)}</div>
      </div>
      <button class="btn btn-primary" style="padding:8px 14px; font-size:0.85rem;" onclick="requestSong('${s.id}', '${escapeAttr(s.title)}')">
        Pedir
      </button>
    </div>`
    )
    .join('');
}

window.requestSong = async function (songId, title) {
  await createCodiOrder({ songId, title });
};

document.getElementById('customOrderBtn').addEventListener('click', async () => {
  const customTitle = document.getElementById('customTitle').value.trim();
  const customArtist = document.getElementById('customArtist').value.trim();
  if (!customTitle) {
    alert('Escribe el nombre de la canción');
    return;
  }
  await createCodiOrder({ customTitle, customArtist, title: customTitle });
});

async function createCodiOrder({ songId, customTitle, customArtist, title }) {
  const requestedBy = requestedByEl.value.trim() || 'Anónimo';
  const res = await fetch('/api/codi/qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      songId,
      customTitle,
      customArtist,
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
  modalSongTitle.textContent = title || data.concept;
  modalAmount.textContent = `$${Number(data.amount).toFixed(2)} MXN`;
  modalQrImg.src = data.qrImage;
  modalRef.textContent = `Referencia ${data.numRef} (${data.mode === 'live' ? 'CoDi Banxico' : 'Demo'})`;
  modalStatus.textContent = 'Esperando pago CoDi...';
  modalStatus.style.color = 'var(--cyan)';
  demoPayBtn.style.display = data.mode === 'demo' ? 'inline-flex' : 'none';
  demoPayBtn.disabled = false;

  paymentModal.classList.add('open');
  startPollingStatus(data.id);
}

function startPollingStatus(orderId) {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const res = await fetch(`/api/codi/status/${encodeURIComponent(orderId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.status === 'PAID') {
        handleOrderPaid();
      }
    } catch (_) {}
  }, 2000);
}

function handleOrderPaid() {
  if (pollTimer) clearInterval(pollTimer);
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
  if (pollTimer) clearInterval(pollTimer);
});

searchInputEl.addEventListener('input', (e) => {
  loadCatalog(e.target.value);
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

function escapeAttr(str) {
  return String(str).replace(/'/g, "\\'");
}

loadCatalog();
connectWS();
