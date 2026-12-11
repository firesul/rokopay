let ytPlayer = null;
let ytReady = Boolean(window.YT && window.YT.Player);
let activeQueueId = null;
let pendingYoutubeId = null;
let advancingNext = false;
let playbackWatchdog = null;

const stageTitle = document.getElementById('stageTitle');
const stageMeta = document.getElementById('stageMeta');
const idleStage = document.getElementById('idleStage');
const ytPlayerContainer = document.getElementById('ytPlayerContainer');
const queueList = document.getElementById('queueList');
const queueCountBadge = document.getElementById('queueCountBadge');
const statRevenue = document.getElementById('statRevenue');
const statCount = document.getElementById('statCount');
const screenModeBadge = document.getElementById('screenModeBadge');
const toastEl = document.getElementById('toast');

async function advanceToNextSong() {
  if (advancingNext) return;
  advancingNext = true;
  try {
    await fetch('/api/screen/next', { method: 'POST' });
  } finally {
    setTimeout(() => {
      advancingNext = false;
    }, 800);
  }
}

function startPlaybackWatchdog() {
  if (playbackWatchdog) clearInterval(playbackWatchdog);
  playbackWatchdog = setInterval(() => {
    if (!activeQueueId || !ytPlayer) return;
    try {
      const state = typeof ytPlayer.getPlayerState === 'function' ? ytPlayer.getPlayerState() : -1;
      if (state === 0) {
        advanceToNextSong();
        return;
      }
      if (typeof ytPlayer.getDuration === 'function' && typeof ytPlayer.getCurrentTime === 'function') {
        const dur = ytPlayer.getDuration();
        const cur = ytPlayer.getCurrentTime();
        if (dur > 2 && cur >= dur - 0.6 && state !== 3) {
          advanceToNextSong();
        }
      }
    } catch (_) {}
  }, 1500);
}

function mountYouTubePlayer(youtubeId) {
  ytPlayerContainer.innerHTML = '<div id="ytPlayerFrame"></div>';
  ytPlayer = new YT.Player('ytPlayerFrame', {
    width: '100%',
    height: '100%',
    videoId: youtubeId,
    playerVars: {
      autoplay: 1,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      origin: window.location.origin
    },
    events: {
      onReady: (e) => {
        e.target.playVideo();
        startPlaybackWatchdog();
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED) {
          advanceToNextSong();
        }
      },
      onError: () => {
        setTimeout(advanceToNextSong, 2000);
      }
    }
  });
  startPlaybackWatchdog();
}

function onYtApiReady() {
  ytReady = true;
  if (pendingYoutubeId && !ytPlayer) {
    const idToPlay = pendingYoutubeId;
    pendingYoutubeId = null;
    mountYouTubePlayer(idToPlay);
  }
}

window.onYouTubeIframeAPIReady = onYtApiReady;

// Respaldo por si iframe_api cargó antes de que screen.js registrara onYouTubeIframeAPIReady
const ytInitCheck = setInterval(() => {
  if (window.YT && window.YT.Player) {
    clearInterval(ytInitCheck);
    if (!ytReady) onYtApiReady();
  }
}, 300);

// Respaldo directo de postMessage de YouTube por si onStateChange no se dispara
window.addEventListener('message', (event) => {
  if (!event.origin || !event.origin.includes('youtube.com')) return;
  try {
    const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    if (
      (data?.event === 'onStateChange' && data?.info === 0) ||
      (data?.event === 'infoDelivery' && data?.info?.playerState === 0)
    ) {
      advanceToNextSong();
    }
  } catch (_) {}
});

async function loadRoomQr() {
  const res = await fetch('/api/room-qr');
  const data = await res.json();
  document.getElementById('roomQrImg').src = data.qrImage;
  document.getElementById('roomUrlText').textContent = data.url;
}

document.getElementById('nextSongBtn').addEventListener('click', advanceToNextSong);

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 4000);
}

function playYouTube(youtubeId) {
  idleStage.style.display = 'none';
  ytPlayerContainer.style.display = 'block';

  if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
    ytPlayer.loadVideoById(youtubeId);
    return;
  }

  if (ytReady && window.YT && YT.Player) {
    mountYouTubePlayer(youtubeId);
  } else {
    pendingYoutubeId = youtubeId;
    ytPlayerContainer.innerHTML = `
      <iframe
        src="https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1&rel=0&enablejsapi=1"
        allow="autoplay; encrypted-media"
        allowfullscreen>
      </iframe>`;
  }
}

function renderScreenState(state) {
  if (state.pey) {
    const isDemo = state.pey.mode === 'demo';
    screenModeBadge.textContent = isDemo ? 'Modo Demo' : 'CoDi En Vivo';
    screenModeBadge.className = `badge ${isDemo ? 'badge-demo' : 'badge-live'}`;
  }

  statRevenue.textContent = `$${Number(state.stats?.totalRevenue || 0).toFixed(2)} MXN`;
  statCount.textContent = String(state.stats?.totalSongsPaid || 0);
  queueCountBadge.textContent = `${state.queue.length} en espera`;

  if (state.nowPlaying) {
    const np = state.nowPlaying;
    stageTitle.textContent = `${np.title}, ${np.artist}`;
    stageMeta.textContent = `Pedida por ${np.requestedBy}${np.priority ? ' (VIP)' : ''}`;

    if (activeQueueId !== np.queueId) {
      activeQueueId = np.queueId;
      playYouTube(np.youtubeId);
    }
  } else {
    activeQueueId = null;
    pendingYoutubeId = null;
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') {
      try { ytPlayer.stopVideo(); } catch (_) {}
    }
    stageTitle.textContent = 'Esperando pedido...';
    stageMeta.textContent = 'Escanea el QR para pedir la siguiente canción';
    idleStage.style.display = 'block';
    ytPlayerContainer.style.display = 'none';
  }

  if (!state.queue.length) {
    queueList.innerHTML = `<div style="color:var(--muted); text-align:center; padding:24px 0;">La cola está vacía.</div>`;
  } else {
    queueList.innerHTML = state.queue
      .map(
        (item, idx) => {
          const thumbUrl = item.youtubeId
            ? `https://i.ytimg.com/vi/${encodeURIComponent(item.youtubeId)}/hqdefault.jpg`
            : '/assets/rokopay-logo.png';
          return `
      <div class="queue-item ${item.priority ? 'vip' : ''}">
        <img class="song-thumb" src="${thumbUrl}" alt="" loading="lazy" />
        <div style="flex:1; min-width:0;">
          <div style="font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            #${idx + 1} ${escapeHtml(item.title)}
          </div>
          <div style="font-size:0.8rem; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${escapeHtml(item.artist)}, por <strong>${escapeHtml(item.requestedBy)}</strong>
          </div>
        </div>
        ${item.priority ? '<span class="badge badge-vip">VIP</span>' : '<span style="font-size:0.78rem; color:var(--cyan); flex-shrink:0;">Normal</span>'}
      </div>`;
        }
      )
      .join('');
  }
}

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}`);

  ws.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.type === 'state') {
      renderScreenState(msg.data);
    } else if (msg.type === 'event' && msg.event === 'payment_confirmed') {
      const s = msg.data?.song;
      if (s) {
        showToast(`Pago CoDi recibido: "${s.title}" por ${s.requestedBy}`);
      }
    }
  };

  ws.onclose = () => setTimeout(connectWS, 2000);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

loadRoomQr();
connectWS();
