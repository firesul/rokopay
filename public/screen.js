let ytPlayer = null;
let ytReady = Boolean(window.YT && window.YT.Player);
let activeQueueId = null;
let pendingYoutubeId = null;
let advancingNext = false;
let playbackWatchdog = null;
let toastTimer = null;
let errorSkipTimer = null;
let autoplayCheckTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let wsFatalError = false;
let hasActiveSession = false;
let currentRoomName = '';
let currentThemeState = null;
let isAdminUnlocked = false;
let unlockedAdminPin = '';
let pendingAdminAction = null;

const LOCK_ICON_SVG = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const UNLOCK_ICON_SVG = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.6"/></svg>';

const WS_BACKOFF_MS = [1500, 3000, 5000];
const TOAST_TYPE_CLASSES = ['toast-info', 'toast-success', 'toast-error'];

const roomMatch = location.pathname.match(/^\/s\/([a-z0-9-]+)/i);
const roomSlug = roomMatch ? roomMatch[1].toLowerCase() : 'astralx';

const mobileLinkEl = document.querySelector('a.tv-control-btn[href="/"], a.tv-control-btn[href="/s/astralx"]');
if (mobileLinkEl) {
  mobileLinkEl.href = `/s/${encodeURIComponent(roomSlug)}`;
}

const stageTitle = document.getElementById('stageTitle');
const stageMeta = document.getElementById('stageMeta');
const idleStage = document.getElementById('idleStage');
const ytPlayerContainer = document.getElementById('ytPlayerContainer');
const stageWatermark = document.getElementById('stageWatermark');
const queueList = document.getElementById('queueList');
const queueCountBadge = document.getElementById('queueCountBadge');
const statRevenue = document.getElementById('statRevenue');
const statCount = document.getElementById('statCount');
const screenModeBadge = document.getElementById('screenModeBadge');
const toastEl = document.getElementById('toast');
const nextSongBtn = document.getElementById('nextSongBtn');
const playerWrapper = document.getElementById('playerWrapper');
const adminUnlockedBadge = document.getElementById('adminUnlockedBadge');
const screenAdminToggleBtn = document.getElementById('screenAdminToggleBtn');
const playerShield = document.getElementById('playerShield');
const screenPinModal = document.getElementById('screenPinModal');
const screenPinForm = document.getElementById('screenPinForm');
const screenPinInput = document.getElementById('screenPinInput');
const screenPinError = document.getElementById('screenPinError');
const screenPinCancelBtn = document.getElementById('screenPinCancelBtn');
const screenPinSubmitBtn = document.getElementById('screenPinSubmitBtn');
const connectionBannerEl = document.getElementById('connectionBanner');
const playerOverlay = document.getElementById('playerOverlay');
const unmutePlayBtn = document.getElementById('unmutePlayBtn');

async function parseJsonSafe(res) {
  try {
    const text = await res.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch (_) {
    return {};
  }
}

function showToast(text, type = 'info') {
  if (!toastEl || !text) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastEl.classList.remove(...TOAST_TYPE_CLASSES);
  const typeClass =
    type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : 'toast-info';
  toastEl.classList.add(typeClass);
  toastEl.textContent = text;
  toastEl.classList.add('show');
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = null;
  }, 4000);
}

function setConnectionBannerVisible(visible) {
  if (!connectionBannerEl) return;
  connectionBannerEl.classList.toggle('is-visible', Boolean(visible));
}

function showPlayerOverlay() {
  if (!playerOverlay) return;
  playerOverlay.classList.add('is-visible');
  playerOverlay.setAttribute('aria-hidden', 'false');
}

function hidePlayerOverlay() {
  if (!playerOverlay) return;
  playerOverlay.classList.remove('is-visible');
  playerOverlay.setAttribute('aria-hidden', 'true');
}

function clearPlaybackTimers() {
  if (errorSkipTimer) {
    clearTimeout(errorSkipTimer);
    errorSkipTimer = null;
  }
  if (autoplayCheckTimer) {
    clearTimeout(autoplayCheckTimer);
    autoplayCheckTimer = null;
  }
}

function scheduleAutoplayCheck(queueId) {
  if (autoplayCheckTimer) {
    clearTimeout(autoplayCheckTimer);
    autoplayCheckTimer = null;
  }
  if (!queueId) return;
  autoplayCheckTimer = setTimeout(() => {
    autoplayCheckTimer = null;
    if (activeQueueId !== queueId || !ytPlayer) return;
    try {
      const state = typeof ytPlayer.getPlayerState === 'function' ? ytPlayer.getPlayerState() : -1;
      if (state === -1 || state === 5 || state === 2) {
        showPlayerOverlay();
      }
    } catch (_) {}
  }, 2500);
}

function setNextBtnLoading(isLoading) {
  if (!nextSongBtn) return;
  nextSongBtn.disabled = Boolean(isLoading);
  nextSongBtn.classList.toggle('is-loading', Boolean(isLoading));
  if (isLoading) {
    nextSongBtn.setAttribute('aria-busy', 'true');
  } else {
    nextSongBtn.removeAttribute('aria-busy');
  }
}

function setPinSubmitLoading(isLoading) {
  if (!screenPinSubmitBtn) return;
  screenPinSubmitBtn.disabled = Boolean(isLoading);
  screenPinSubmitBtn.classList.toggle('is-loading', Boolean(isLoading));
  if (isLoading) {
    screenPinSubmitBtn.setAttribute('aria-busy', 'true');
  } else {
    screenPinSubmitBtn.removeAttribute('aria-busy');
  }
}

function updatePlayerLockUI() {
  const isPlayingVideo = Boolean(ytPlayerContainer && ytPlayerContainer.style.display !== 'none');
  const locked = !isAdminUnlocked;
  if (playerShield) {
    playerShield.style.display = isPlayingVideo && locked ? 'block' : 'none';
  }
  if (ytPlayerContainer) {
    ytPlayerContainer.inert = locked;
    const iframe = ytPlayerContainer.querySelector('iframe');
    if (iframe) {
      iframe.setAttribute('tabindex', locked ? '-1' : '0');
    }
  }
  if (playerWrapper) {
    playerWrapper.classList.toggle('is-admin-unlocked', isAdminUnlocked);
  }
  if (adminUnlockedBadge) {
    adminUnlockedBadge.setAttribute('aria-hidden', isAdminUnlocked ? 'false' : 'true');
  }
  if (screenAdminToggleBtn) {
    screenAdminToggleBtn.innerHTML = isAdminUnlocked
      ? `${UNLOCK_ICON_SVG}<span>Bloquear</span>`
      : `${LOCK_ICON_SVG}<span>Admin</span>`;
    screenAdminToggleBtn.classList.toggle('is-active', isAdminUnlocked);
    screenAdminToggleBtn.setAttribute('aria-pressed', isAdminUnlocked ? 'true' : 'false');
  }
}

function openScreenPinModal(onUnlocked) {
  pendingAdminAction = typeof onUnlocked === 'function' ? onUnlocked : null;
  if (!screenPinModal) return;
  if (screenPinError) {
    screenPinError.textContent = '';
    screenPinError.classList.remove('is-visible');
  }
  if (screenPinInput) {
    screenPinInput.value = '';
  }
  screenPinModal.classList.add('open');
  screenPinModal.setAttribute('aria-hidden', 'false');
  setTimeout(() => screenPinInput && screenPinInput.focus(), 60);
}

function closeScreenPinModal() {
  if (screenPinModal) {
    screenPinModal.classList.remove('open');
    screenPinModal.setAttribute('aria-hidden', 'true');
  }
  pendingAdminAction = null;
}

if (playerShield) {
  playerShield.addEventListener('click', () => {
    showToast('Solo el administrador puede pausar o adelantar el video', 'info');
  });
}

if (screenAdminToggleBtn) {
  screenAdminToggleBtn.addEventListener('click', () => {
    if (isAdminUnlocked) {
      isAdminUnlocked = false;
      unlockedAdminPin = '';
      sessionStorage.removeItem('rokopay_pin_' + roomSlug);
      updatePlayerLockUI();
      showToast('Controles bloqueados para usuarios', 'info');
    } else {
      openScreenPinModal();
    }
  });
}

if (screenPinCancelBtn) {
  screenPinCancelBtn.addEventListener('click', closeScreenPinModal);
}
if (screenPinModal) {
  screenPinModal.addEventListener('click', (e) => {
    if (e.target === screenPinModal) closeScreenPinModal();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && screenPinModal && screenPinModal.classList.contains('open')) {
    closeScreenPinModal();
  }
});

if (screenPinForm) {
  screenPinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = (screenPinInput?.value || '').trim();
    if (!pin) return;
    if (screenPinError) {
      screenPinError.textContent = '';
      screenPinError.classList.remove('is-visible');
    }
    setPinSubmitLoading(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, requireRole: 'admin' })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok || data.role !== 'admin') {
        if (screenPinError) {
          screenPinError.textContent = data.error || 'PIN de administrador incorrecto';
          screenPinError.classList.add('is-visible');
        }
        return;
      }
      unlockedAdminPin = pin;
      sessionStorage.removeItem('rokopay_pin_' + roomSlug);
      isAdminUnlocked = true;
      updatePlayerLockUI();
      const cb = pendingAdminAction;
      closeScreenPinModal();
      showToast('Controles de administrador desbloqueados', 'success');
      if (cb) cb();
    } catch (_) {
      if (screenPinError) {
        screenPinError.textContent = 'Error de conexión al verificar PIN';
        screenPinError.classList.add('is-visible');
      }
    } finally {
      setPinSubmitLoading(false);
    }
  });
}

async function advanceToNextSong({ manual = false, reason = 'ended' } = {}) {
  if (manual && !isAdminUnlocked) {
    openScreenPinModal(() => advanceToNextSong({ manual: true }));
    return;
  }
  if (advancingNext) return;
  advancingNext = true;
  clearPlaybackTimers();
  hidePlayerOverlay();
  setNextBtnLoading(true);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (manual) {
      const savedToken = sessionStorage.getItem('rokopay_admin_token_' + roomSlug) || '';
      if (savedToken) headers['x-admin-token'] = savedToken;
      if (unlockedAdminPin) headers['x-admin-pin'] = unlockedAdminPin;
    }
    const res = await fetch('/api/screen/next', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        room: roomSlug,
        manual: Boolean(manual),
        reason: manual ? 'manual' : reason,
        expectedQueueId: manual ? undefined : activeQueueId
      })
    });
    if (!res.ok) {
      const data = await parseJsonSafe(res);
      if (res.status === 401 && manual) {
        isAdminUnlocked = false;
        unlockedAdminPin = '';
        sessionStorage.removeItem('rokopay_pin_' + roomSlug);
        updatePlayerLockUI();
        openScreenPinModal(() => advanceToNextSong({ manual: true }));
      }
      showToast(data.error || 'No se pudo avanzar a la siguiente canción', 'error');
    }
  } catch (_) {
    showToast('Error de conexión al avanzar canción', 'error');
  } finally {
    setNextBtnLoading(false);
    setTimeout(() => {
      advancingNext = false;
    }, 800);
  }
}

function stopPlaybackWatchdog() {
  if (playbackWatchdog) {
    clearInterval(playbackWatchdog);
    playbackWatchdog = null;
  }
}

function startPlaybackWatchdog() {
  stopPlaybackWatchdog();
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

function handlePlaybackError() {
  const failedQueueId = activeQueueId;
  clearPlaybackTimers();
  hidePlayerOverlay();
  showToast('Video no disponible. Saltando...', 'error');
  errorSkipTimer = setTimeout(() => {
    errorSkipTimer = null;
    if (activeQueueId === failedQueueId && failedQueueId !== null) {
      advanceToNextSong({ reason: 'error' });
    }
  }, 2000);
}

function mountYouTubePlayer(youtubeId) {
  const targetQueueId = activeQueueId;
  hidePlayerOverlay();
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
        updatePlayerLockUI();
        try {
          e.target.playVideo();
        } catch (_) {}
        startPlaybackWatchdog();
        scheduleAutoplayCheck(activeQueueId || targetQueueId);
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING) {
          if (autoplayCheckTimer) {
            clearTimeout(autoplayCheckTimer);
            autoplayCheckTimer = null;
          }
          hidePlayerOverlay();
        } else if (e.data === YT.PlayerState.ENDED) {
          clearPlaybackTimers();
          hidePlayerOverlay();
          advanceToNextSong();
        }
      },
      onError: () => {
        handlePlaybackError();
      }
    }
  });
  startPlaybackWatchdog();
  scheduleAutoplayCheck(targetQueueId);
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

// Respaldo acotado (máx 40 intentos / 12s) por si iframe_api cargó antes de screen.js
if (!ytReady) {
  let ytInitTicks = 0;
  const ytInitCheck = setInterval(() => {
    ytInitTicks += 1;
    if (window.YT && window.YT.Player) {
      clearInterval(ytInitCheck);
      if (!ytReady) onYtApiReady();
      return;
    }
    if (ytInitTicks >= 40) {
      clearInterval(ytInitCheck);
    }
  }, 300);
}

// Respaldo directo de postMessage de YouTube por si onStateChange no se dispara
window.addEventListener('message', (event) => {
  if (event.origin !== 'https://www.youtube.com' && event.origin !== 'https://www.youtube-nocookie.com') return;
  try {
    const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    if (
      (data?.event === 'onStateChange' && data?.info === 0) ||
      (data?.event === 'infoDelivery' && data?.info?.playerState === 0)
    ) {
      advanceToNextSong();
    } else if (
      (data?.event === 'onStateChange' && data?.info === 1) ||
      (data?.event === 'infoDelivery' && data?.info?.playerState === 1)
    ) {
      if (autoplayCheckTimer) {
        clearTimeout(autoplayCheckTimer);
        autoplayCheckTimer = null;
      }
      hidePlayerOverlay();
    }
  } catch (_) {}
});

if (unmutePlayBtn) {
  unmutePlayBtn.addEventListener('click', () => {
    if (ytPlayer) {
      try {
        if (typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch (_) {}
      try {
        if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
      } catch (_) {}
    }
    hidePlayerOverlay();
  });
}

async function loadRoomQr() {
  try {
    const res = await fetch(`/api/room-qr?room=${encodeURIComponent(roomSlug)}`);
    if (!res.ok) return;
    const data = await parseJsonSafe(res);
    const roomQrImg = document.getElementById('roomQrImg');
    const roomUrlText = document.getElementById('roomUrlText');
    if (roomQrImg && data.qrImage) roomQrImg.src = data.qrImage;
    if (roomUrlText && data.url) roomUrlText.textContent = data.url;
  } catch (_) {
    showToast('No se pudo cargar el QR de la sala', 'error');
  }
}

if (nextSongBtn) {
  nextSongBtn.addEventListener('click', () => advanceToNextSong({ manual: true }));
}

function playYouTube(youtubeId) {
  clearPlaybackTimers();
  hidePlayerOverlay();

  if (!youtubeId) {
    handlePlaybackError();
    return;
  }

  idleStage.style.display = 'none';
  ytPlayerContainer.style.display = 'block';
  updatePlayerLockUI();

  if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
    ytPlayer.loadVideoById(youtubeId);
    startPlaybackWatchdog();
    scheduleAutoplayCheck(activeQueueId);
    return;
  }

  if (ytReady && window.YT && YT.Player) {
    mountYouTubePlayer(youtubeId);
  } else {
    pendingYoutubeId = youtubeId;
    ytPlayerContainer.innerHTML = `
      <iframe
        src="https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}"
        allow="autoplay; encrypted-media"
        allowfullscreen>
      </iframe>`;
    updatePlayerLockUI();
  }
}

function renderStageWatermark(theme, roomName) {
  if (!stageWatermark) return;
  const t = theme || currentThemeState || (window.RokoTheme && window.RokoTheme.getCurrent ? window.RokoTheme.getCurrent() : {});
  const mode = t.watermarkMode || 'name';
  const fallbackName = (roomName || currentRoomName || roomSlug || 'RokoPay').trim();
  const customText = typeof t.watermarkText === 'string' ? t.watermarkText.trim() : '';
  const logoSrc = typeof t.watermarkLogo === 'string' ? t.watermarkLogo.trim() : '';

  if (mode === 'none') {
    stageWatermark.style.display = 'none';
    stageWatermark.textContent = '';
    return;
  }

  stageWatermark.textContent = '';

  if (mode === 'logo' && logoSrc) {
    const img = document.createElement('img');
    img.src = logoSrc;
    img.alt = customText || fallbackName;
    img.className = 'stage-watermark-logo';
    img.onerror = () => renderStageWatermark({ ...t, watermarkMode: 'name' }, fallbackName);
    stageWatermark.appendChild(img);
    if (customText) {
      const caption = document.createElement('span');
      caption.className = 'stage-watermark-caption';
      caption.textContent = customText;
      stageWatermark.appendChild(caption);
    }
    stageWatermark.classList.add('is-logo');
    stageWatermark.style.display = 'inline-flex';
    return;
  }

  stageWatermark.classList.remove('is-logo');
  const dot = document.createElement('span');
  dot.className = 'stage-watermark-dot';
  const label = document.createElement('span');
  label.className = 'stage-watermark-text';
  label.textContent = customText || fallbackName;
  stageWatermark.appendChild(dot);
  stageWatermark.appendChild(label);
  stageWatermark.style.display = 'inline-flex';
}

window.addEventListener('rokotheme:change', (ev) => {
  if (ev?.detail?.theme) {
    currentThemeState = ev.detail.theme;
    renderStageWatermark(currentThemeState, currentRoomName);
  }
});

function renderScreenState(state) {
  const queue = Array.isArray(state.queue) ? state.queue : [];
  hasActiveSession = Boolean(state.nowPlaying || queue.length > 0);

  const prevRoomName = currentRoomName;
  if (state.room?.name) {
    currentRoomName = state.room.name;
    if (roomSlug !== 'astralx') {
      document.title = `${state.room.name} — Pantalla RokoPay`;
    }
  }
  const roomNameChanged = currentRoomName !== prevRoomName;

  let themeDispatched = false;
  if (state.theme && window.RokoTheme) {
    currentThemeState = state.theme;
    themeDispatched = Boolean(window.RokoTheme.apply(state.theme, { themeVersion: state.themeVersion }));
  }
  if (roomNameChanged && !themeDispatched) {
    renderStageWatermark(state.theme || currentThemeState, currentRoomName);
  }

  if (state.pey && screenModeBadge) {
    const isDemo = state.pey.mode === 'demo';
    screenModeBadge.textContent = isDemo ? 'Modo Demo' : 'CoDi En Vivo';
    screenModeBadge.className = `badge ${isDemo ? 'badge-demo' : 'badge-live'}`;
  }

  statRevenue.textContent = `$${Number(state.stats?.totalRevenue || 0).toFixed(2)} MXN`;
  statCount.textContent = String(state.stats?.totalSongsPaid || 0);
  queueCountBadge.textContent = `${queue.length} en espera`;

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
    stopPlaybackWatchdog();
    clearPlaybackTimers();
    hidePlayerOverlay();
    if (ytPlayer && typeof ytPlayer.stopVideo === 'function') {
      try {
        ytPlayer.stopVideo();
      } catch (_) {}
    }
    stageTitle.textContent = 'Esperando pedido...';
    stageMeta.textContent = 'Escanea el QR para pedir la siguiente canción';
    idleStage.style.display = 'block';
    ytPlayerContainer.style.display = 'none';
    updatePlayerLockUI();
  }

  reconcileQueueList(queue);
}

function createQueueItemElement(key) {
  const itemEl = document.createElement('div');
  itemEl.className = 'queue-item';
  itemEl.dataset.queueId = key;

  const img = document.createElement('img');
  img.className = 'song-thumb';
  img.alt = '';
  img.loading = 'lazy';

  const body = document.createElement('div');
  body.className = 'queue-item-body';

  const titleEl = document.createElement('div');
  titleEl.className = 'queue-item-title';

  const metaEl = document.createElement('div');
  metaEl.className = 'queue-item-meta';
  const artistNode = document.createTextNode('');
  const requestedByEl = document.createElement('strong');
  metaEl.appendChild(artistNode);
  metaEl.appendChild(requestedByEl);

  body.appendChild(titleEl);
  body.appendChild(metaEl);

  const tierEl = document.createElement('span');

  itemEl.appendChild(img);
  itemEl.appendChild(body);
  itemEl.appendChild(tierEl);
  return itemEl;
}

function reconcileQueueList(queue) {
  if (!queueList) return;
  if (!queue.length) {
    const existingEmpty = queueList.children.length === 1 && queueList.firstElementChild?.classList.contains('queue-empty');
    if (!existingEmpty || queueList.firstElementChild.textContent !== 'La cola está vacía.') {
      queueList.innerHTML = `<div class="queue-empty">La cola está vacía.</div>`;
    }
    return;
  }

  const desiredKeys = new Set();
  const keyedItems = queue.map((item, idx) => {
    const key = String(item.queueId ?? item.orderId ?? `${item.youtubeId || item.songId || 'song'}-${idx}`);
    desiredKeys.add(key);
    return { item, idx, key };
  });

  const existingById = new Map();
  for (const child of Array.from(queueList.children)) {
    const key = child.dataset?.queueId;
    if (key && desiredKeys.has(key) && !existingById.has(key)) {
      existingById.set(key, child);
    } else {
      child.remove();
    }
  }

  for (const { item, idx, key } of keyedItems) {
    let el = existingById.get(key);
    if (!el) {
      el = createQueueItemElement(key);
    }

    const isVip = Boolean(item.priority);
    el.classList.toggle('vip', isVip);

    const thumbUrl = item.youtubeId
      ? `https://i.ytimg.com/vi/${encodeURIComponent(item.youtubeId)}/hqdefault.jpg`
      : '/assets/rokopay-logo.png';
    const img = el.querySelector('.song-thumb');
    if (img && img.dataset.thumbSrc !== thumbUrl) {
      img.dataset.thumbSrc = thumbUrl;
      img.src = thumbUrl;
    }

    const titleEl = el.querySelector('.queue-item-title');
    const nextTitle = `#${idx + 1} ${item.title || ''}`;
    if (titleEl && titleEl.textContent !== nextTitle) {
      titleEl.textContent = nextTitle;
    }

    const metaEl = el.querySelector('.queue-item-meta');
    const artistText = `${item.artist || ''}, por `;
    const requestedByText = String(item.requestedBy || '');
    if (metaEl && (metaEl.dataset.artist !== artistText || metaEl.dataset.requestedBy !== requestedByText)) {
      metaEl.dataset.artist = artistText;
      metaEl.dataset.requestedBy = requestedByText;
      const strongEl = metaEl.querySelector('strong');
      if (metaEl.firstChild && metaEl.firstChild.nodeType === Node.TEXT_NODE) {
        metaEl.firstChild.nodeValue = artistText;
      } else {
        metaEl.insertBefore(document.createTextNode(artistText), strongEl || null);
      }
      if (strongEl) {
        strongEl.textContent = requestedByText;
      }
    }

    const tierEl = el.lastElementChild;
    const nextPriorityStr = isVip ? '1' : '0';
    if (tierEl && tierEl.dataset.priority !== nextPriorityStr) {
      tierEl.dataset.priority = nextPriorityStr;
      tierEl.className = isVip ? 'badge badge-vip' : 'queue-tier-normal';
      tierEl.textContent = isVip ? 'VIP' : 'Normal';
    }

    const currentChild = queueList.children[idx];
    if (currentChild !== el) {
      queueList.insertBefore(el, currentChild || null);
    }
  }
}

function scheduleReconnect() {
  if (wsFatalError || reconnectTimer) return;
  const delay = WS_BACKOFF_MS[Math.min(reconnectAttempt, WS_BACKOFF_MS.length - 1)];
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWS();
  }, delay);
}

function handleWsRoomError(message) {
  wsFatalError = true;
  hasActiveSession = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  stopPlaybackWatchdog();
  clearPlaybackTimers();
  hidePlayerOverlay();
  setConnectionBannerVisible(false);

  const errText = message || 'Esta sala no existe o ya no está disponible.';
  if (screenModeBadge) {
    screenModeBadge.textContent = 'Sala no encontrada';
    screenModeBadge.className = 'badge badge-demo';
  }
  if (stageTitle) stageTitle.textContent = 'Sala no encontrada';
  if (stageMeta) stageMeta.textContent = errText;
  if (queueCountBadge) queueCountBadge.textContent = 'Sin sala';
  if (queueList) {
    queueList.innerHTML = `<div class="queue-empty">${escapeHtml(errText)}</div>`;
  }
  showToast(errText, 'error');
}

function connectWS() {
  if (wsFatalError) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws;
  try {
    ws = new WebSocket(`${proto}//${location.host}?room=${encodeURIComponent(roomSlug)}`);
  } catch (_) {
    setConnectionBannerVisible(true);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    reconnectAttempt = 0;
    setConnectionBannerVisible(false);
  };

  ws.onmessage = (evt) => {
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch (_) {
      return;
    }
    if (msg.type === 'error') {
      handleWsRoomError(msg.error || msg.message);
      try {
        ws.close();
      } catch (_) {}
      return;
    }
    if (msg.type === 'state' && msg.data) {
      renderScreenState(msg.data);
    } else if (msg.type === 'theme' && msg.data?.theme) {
      currentThemeState = msg.data.theme;
      if (window.RokoTheme) {
        window.RokoTheme.apply(msg.data.theme, { themeVersion: msg.data.themeVersion });
      } else {
        renderStageWatermark(currentThemeState, currentRoomName);
      }
    } else if (msg.type === 'event' && msg.event === 'payment_confirmed') {
      const s = msg.data?.song;
      if (s) {
        showToast(`Pago CoDi recibido: "${s.title}" por ${s.requestedBy}`, 'success');
      }
    }
  };

  ws.onerror = () => {
    try {
      ws.close();
    } catch (_) {}
  };

  ws.onclose = () => {
    if (wsFatalError) return;
    setConnectionBannerVisible(true);
    scheduleReconnect();
  };
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

loadRoomQr();
connectWS();

// Mantiene despierto el servidor (Render Free) solo mientras haya canción activa o en cola
setInterval(() => {
  if (!hasActiveSession) return;
  fetch('/api/ping').catch(() => {});
}, 5 * 60 * 1000);
