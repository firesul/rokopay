let selectedTier = 'normal';
let currentOrderId = null;
let currentPendingSong = null;
let pollTimer = null;
let searchTimer = null;
let toastTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let wsFatalError = false;
let isDemoMode = true;

let modalSessionId = 0;
let orderInFlight = false;
let pushInFlight = false;
let demoPayInFlight = false;
let lastPaidOrderId = null;
let currentDisplayedSongs = [];

const roomMatch = location.pathname.match(/^\/s\/([a-z0-9-]+)/i);
const roomSlug = roomMatch ? roomMatch[1].toLowerCase() : 'astralx';
const HISTORY_KEY = `rokopay_history_v1_${roomSlug}`;

const screenLinkEl = document.querySelector('a[href="/screen"]');
if (screenLinkEl) {
  screenLinkEl.href = roomSlug === 'astralx' ? '/screen' : `/s/${encodeURIComponent(roomSlug)}/screen`;
}
const adminLinkEl = document.querySelector('a[href="/admin"]');
if (adminLinkEl) {
  adminLinkEl.href = roomSlug === 'astralx' ? '/admin' : `/s/${encodeURIComponent(roomSlug)}/admin`;
}
const WS_BACKOFF_MS = [1500, 3000, 5000];
const MODAL_STATUS_CLASSES = ['is-pending', 'is-sending', 'is-paid', 'is-error'];
const TOAST_TYPE_CLASSES = ['toast-info', 'toast-success', 'toast-error'];

const songListEl = document.getElementById('songList');
const listSectionLabelEl = document.getElementById('listSectionLabel');
const searchInputEl = document.getElementById('searchInput');
const requestedByEl = document.getElementById('requestedBy');
const modeBadgeEl = document.getElementById('modeBadge');
const nowPlayingCardEl = document.getElementById('nowPlayingCard');
const nowPlayingTitleEl = document.getElementById('nowPlayingTitle');
const nowPlayingMetaEl = document.getElementById('nowPlayingMeta');

const customTitleEl = document.getElementById('customTitle');
const customArtistEl = document.getElementById('customArtist');
const customOrderBtn = document.getElementById('customOrderBtn');
const customOrderErrorEl = document.getElementById('customOrderError');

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
const pushPhoneErrorEl = document.getElementById('pushPhoneError');

const appToastEl = document.getElementById('appToast');
const connectionBannerEl = document.getElementById('connectionBanner');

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
  if (!appToastEl || !text) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  appToastEl.classList.remove(...TOAST_TYPE_CLASSES);
  const typeClass =
    type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : 'toast-info';
  appToastEl.classList.add(typeClass);
  appToastEl.textContent = text;
  appToastEl.classList.add('show');
  toastTimer = setTimeout(() => {
    appToastEl.classList.remove('show');
    toastTimer = null;
  }, 4000);
}

function setInlineError(errorEl, inputEl, message) {
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.classList.add('is-visible');
  }
  if (inputEl) {
    inputEl.classList.add('is-invalid');
  }
}

function clearInlineError(errorEl, inputEl) {
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.classList.remove('is-visible');
  }
  if (inputEl) {
    inputEl.classList.remove('is-invalid');
  }
}

function setModalStatus(text, stateClass = 'is-pending') {
  if (!modalStatus) return;
  modalStatus.textContent = text;
  modalStatus.classList.remove(...MODAL_STATUS_CLASSES);
  if (stateClass) {
    modalStatus.classList.add(stateClass);
  }
}

function setButtonLoading(btn, isLoading, loadingText) {
  if (!btn) return;
  if (isLoading) {
    if (btn.dataset.originalHtml === undefined) {
      btn.dataset.originalHtml = btn.innerHTML;
    }
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('is-loading');
    if (loadingText) {
      btn.textContent = loadingText;
    }
  } else {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.classList.remove('is-loading');
    if (btn.dataset.originalHtml !== undefined) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

function setConnectionBannerVisible(visible) {
  if (!connectionBannerEl) return;
  connectionBannerEl.classList.toggle('is-visible', Boolean(visible));
}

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
    (youtubeId ? `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg` : '');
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
    currentDisplayedSongs = [];
    songListEl.innerHTML = `
      <div class="list-empty">
        Busca cualquier canción en YouTube <span class="dir-mobile">arriba</span><span class="dir-desktop">a la izquierda</span> para pedirla con CoDi. Tus pedidos recientes aparecerán aquí.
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
    const data = await parseJsonSafe(res);
    if (searchInputEl.value.trim() !== q) return;
    if (!res.ok) {
      currentDisplayedSongs = [];
      songListEl.innerHTML = `
        <div class="list-empty">
          ${escapeHtml(data.error || 'No se pudo buscar en YouTube en este momento. Intenta de nuevo.')}
        </div>`;
      return;
    }
    renderSongs(Array.isArray(data.songs) ? data.songs : []);
  } catch (_) {
    if (searchInputEl.value.trim() !== q) return;
    currentDisplayedSongs = [];
    songListEl.innerHTML = `
      <div class="list-empty">
        No se pudo buscar en YouTube en este momento. Intenta de nuevo.
      </div>`;
  }
}

function renderSongs(songs) {
  currentDisplayedSongs = songs;
  if (!songs.length) {
    songListEl.innerHTML = `
      <div class="list-empty">
        No encontramos canciones con esa búsqueda.
      </div>`;
    return;
  }

  songListEl.innerHTML = songs
    .map((s, idx) => {
      const thumbUrl =
        s.thumbnail ||
        (s.youtubeId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(s.youtubeId)}/hqdefault.jpg`
          : '/assets/rokopay-logo.png');
      const meta = [s.artist, s.duration].filter(Boolean).join(' · ');
      return `
      <div class="song-item">
        <img class="song-thumb" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" />
        <div class="song-info">
          <div class="song-title">${escapeHtml(s.title)}</div>
          <div class="song-artist">${escapeHtml(meta)}</div>
        </div>
        <button type="button" class="btn btn-primary song-request-btn" data-song-idx="${idx}">
          Pedir
        </button>
      </div>`;
    })
    .join('');
}

if (songListEl) {
  songListEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('.song-request-btn[data-song-idx]');
    if (!btn || !songListEl.contains(btn)) return;
    const index = Number(btn.dataset.songIdx);
    const song = currentDisplayedSongs[index];
    if (!song) return;
    await createCodiOrder(
      {
        songId: song.id,
        title: song.title,
        artist: song.artist,
        youtubeId: song.youtubeId,
        duration: song.duration,
        thumbnail: song.thumbnail
      },
      btn
    );
  });
}

if (customTitleEl) {
  customTitleEl.addEventListener('input', () => {
    clearInlineError(customOrderErrorEl, customTitleEl);
  });
  customTitleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (customOrderBtn && !customOrderBtn.disabled) customOrderBtn.click();
    }
  });
}

if (customArtistEl) {
  customArtistEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (customOrderBtn && !customOrderBtn.disabled) customOrderBtn.click();
    }
  });
}

if (customOrderBtn) {
  customOrderBtn.addEventListener('click', async () => {
    const customTitle = (customTitleEl?.value || '').trim();
    const customArtist = (customArtistEl?.value || '').trim();
    if (!customTitle) {
      setInlineError(customOrderErrorEl, customTitleEl, 'Escribe el nombre o link de la canción');
      customTitleEl?.focus();
      return;
    }
    clearInlineError(customOrderErrorEl, customTitleEl);
    await createCodiOrder(
      {
        customTitle,
        customArtist,
        title: customTitle,
        artist: customArtist || 'Pedido especial'
      },
      customOrderBtn
    );
  });
}

async function createCodiOrder(
  { songId, customTitle, customArtist, title, artist, youtubeId, duration, thumbnail },
  triggerBtn
) {
  if (orderInFlight) return;
  orderInFlight = true;
  setButtonLoading(triggerBtn, true, 'Generando...');

  try {
    const requestedBy = (requestedByEl?.value || '').trim() || 'Anónimo';
    const roomPinHeaders = { 'Content-Type': 'application/json' };
    const savedRoomPin = sessionStorage.getItem('rokopay_room_pin_' + roomSlug) || '';
    if (savedRoomPin) roomPinHeaders['x-room-pin'] = savedRoomPin;
    const res = await fetch('/api/codi/qr', {
      method: 'POST',
      headers: roomPinHeaders,
      body: JSON.stringify({
        songId,
        customTitle,
        customArtist,
        title,
        artist,
        youtubeId,
        tier: selectedTier,
        requestedBy,
        room: roomSlug
      })
    });

    const data = await parseJsonSafe(res);
    if (!res.ok) {
      if (res.status === 401 && data.code === 'ROOM_PIN_REQUIRED') {
        sessionStorage.removeItem('rokopay_room_pin_' + roomSlug);
        roomPinVerified = false;
        openRoomPinModal();
      }
      showToast(data.error || 'No se pudo generar el cobro CoDi', 'error');
      return;
    }

    const resolvedYtId = youtubeId || data.youtubeId || '';
    const resolvedTitle = data.title || title || data.concept;
    const resolvedArtist = data.artist || artist || 'YouTube';
    const pendingSong = {
      id: songId,
      title: resolvedTitle,
      artist: resolvedArtist,
      youtubeId: resolvedYtId,
      duration,
      thumbnail:
        thumbnail ||
        (resolvedYtId ? `https://i.ytimg.com/vi/${encodeURIComponent(resolvedYtId)}/hqdefault.jpg` : ''),
      customTitle,
      customArtist
    };

    openPaymentModal(data, pendingSong);
  } catch (_) {
    showToast('Error de conexión al generar el cobro CoDi', 'error');
  } finally {
    orderInFlight = false;
    setButtonLoading(triggerBtn, false);
  }
}

function openPaymentModal(orderData, pendingSong) {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  modalSessionId += 1;
  const sessionId = modalSessionId;

  currentOrderId = orderData.id;
  currentPendingSong = pendingSong;
  lastPaidOrderId = null;
  pushInFlight = false;
  demoPayInFlight = false;

  modalSongTitle.textContent = pendingSong.title;
  modalAmount.textContent = `$${Number(orderData.amount).toFixed(2)} MXN`;
  modalQrImg.src = orderData.qrImage;
  modalRef.textContent = `Referencia ${orderData.numRef} (${orderData.mode === 'live' ? 'CoDi Banxico' : 'Demo'})`;
  setModalStatus('Esperando pago CoDi...', 'is-pending');

  clearInlineError(pushPhoneErrorEl, pushPhoneInput);
  setButtonLoading(sendPushBtn, false);
  setButtonLoading(demoPayBtn, false);

  if (demoPayBtn) {
    demoPayBtn.style.display = orderData.mode === 'demo' ? 'inline-flex' : 'none';
  }

  paymentModal.classList.add('open');
  paymentModal.setAttribute('aria-hidden', 'false');
  startPollingStatus(orderData.id, sessionId);
}

function closePaymentModal() {
  modalSessionId += 1;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  currentOrderId = null;
  currentPendingSong = null;
  pushInFlight = false;
  demoPayInFlight = false;

  clearInlineError(pushPhoneErrorEl, pushPhoneInput);
  setButtonLoading(sendPushBtn, false);
  setButtonLoading(demoPayBtn, false);

  paymentModal.classList.remove('open');
  paymentModal.setAttribute('aria-hidden', 'true');
}

if (pushPhoneInput) {
  pushPhoneInput.addEventListener('input', () => {
    clearInlineError(pushPhoneErrorEl, pushPhoneInput);
  });
  pushPhoneInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (sendPushBtn && !sendPushBtn.disabled) sendPushBtn.click();
    }
  });
}

if (sendPushBtn) {
  sendPushBtn.addEventListener('click', async () => {
    if (pushInFlight || !currentPendingSong || !currentOrderId) return;
    let phone = (pushPhoneInput?.value || '').replace(/\D/g, '');
    if (phone.length === 13 && phone.startsWith('521')) {
      phone = phone.slice(3);
    } else if (phone.length === 12 && phone.startsWith('52')) {
      phone = phone.slice(2);
    }
    if (!/^\d{10}$/.test(phone)) {
      setInlineError(pushPhoneErrorEl, pushPhoneInput, 'Ingresa tu número celular de 10 dígitos');
      pushPhoneInput?.focus();
      return;
    }

    clearInlineError(pushPhoneErrorEl, pushPhoneInput);
    const sessionId = modalSessionId;
    const pendingSnapshot = { ...currentPendingSong };
    pushInFlight = true;
    setButtonLoading(sendPushBtn, true, 'Enviando...');
    setModalStatus('Enviando notificación CoDi a tu celular...', 'is-sending');

    try {
      const requestedBy = (requestedByEl?.value || '').trim() || 'Anónimo';
      const pnHeaders = { 'Content-Type': 'application/json' };
      const savedRoomPin = sessionStorage.getItem('rokopay_room_pin_' + roomSlug) || '';
      if (savedRoomPin) pnHeaders['x-room-pin'] = savedRoomPin;
      const res = await fetch('/api/codi/pn', {
        method: 'POST',
        headers: pnHeaders,
        body: JSON.stringify({
          songId: pendingSnapshot.id,
          customTitle: pendingSnapshot.customTitle,
          customArtist: pendingSnapshot.customArtist,
          title: pendingSnapshot.title,
          artist: pendingSnapshot.artist,
          youtubeId: pendingSnapshot.youtubeId,
          tier: selectedTier,
          requestedBy,
          phoneNumber: phone,
          room: roomSlug
        })
      });
      const data = await parseJsonSafe(res);
      if (sessionId !== modalSessionId) return;

      if (!res.ok) {
        if (res.status === 401 && data.code === 'ROOM_PIN_REQUIRED') {
          sessionStorage.removeItem('rokopay_room_pin_' + roomSlug);
          roomPinVerified = false;
          closePaymentModal();
          openRoomPinModal();
        }
        const msg = data.error || 'No se pudo enviar la notificación CoDi';
        setModalStatus(msg, 'is-error');
        showToast(msg, 'error');
        return;
      }

      currentOrderId = data.id;
      modalRef.textContent = `Notificación CoDi enviada al ${phone} (Ref. ${data.numRef})`;
      setModalStatus('Revisa la notificación de tu banco y autoriza el pago.', 'is-pending');
      showToast(`Notificación CoDi enviada al ${phone}`, 'info');
      startPollingStatus(data.id, sessionId);
    } catch (_) {
      if (sessionId !== modalSessionId) return;
      const msg = 'Error de conexión al enviar notificación CoDi';
      setModalStatus(msg, 'is-error');
      showToast(msg, 'error');
    } finally {
      pushInFlight = false;
      setButtonLoading(sendPushBtn, false);
      if (sessionId === modalSessionId && lastPaidOrderId && lastPaidOrderId === currentOrderId) {
        sendPushBtn.disabled = true;
      }
    }
  });
}

// Polling de respaldo conservador (cada 6s, máx 20 intentos) para cuidar cuota API; WebSocket avisa al instante
function startPollingStatus(orderId, sessionId) {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  let attempts = 0;
  pollTimer = setInterval(async () => {
    if (sessionId !== modalSessionId || currentOrderId !== orderId) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    attempts += 1;
    if (attempts > 20) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    try {
      const res = await fetch(`/api/codi/status/${encodeURIComponent(orderId)}`);
      if (sessionId !== modalSessionId || currentOrderId !== orderId) return;
      if (!res.ok) return;
      const data = await parseJsonSafe(res);
      if (sessionId !== modalSessionId || currentOrderId !== orderId) return;
      if (data.status === 'PAID') {
        handleOrderPaid(orderId, sessionId);
      }
    } catch (_) {}
  }, 6000);
}

function handleOrderPaid(paidOrderId, sessionId) {
  if (sessionId !== undefined && sessionId !== modalSessionId) return;
  if (paidOrderId && currentOrderId && paidOrderId !== currentOrderId) return;
  const resolvedOrderId = paidOrderId || currentOrderId;
  if (!resolvedOrderId || lastPaidOrderId === resolvedOrderId) return;
  lastPaidOrderId = resolvedOrderId;

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (currentPendingSong) {
    const wasCustom = Boolean(currentPendingSong.customTitle);
    saveToLocalHistory(currentPendingSong);
    currentPendingSong = null;
    if (wasCustom) {
      if (customTitleEl) customTitleEl.value = '';
      if (customArtistEl) customArtistEl.value = '';
    }
    if (searchInputEl && !searchInputEl.value.trim()) {
      renderHistory();
    }
  }
  setModalStatus('Pago CoDi confirmado. Tu canción ya está en la pantalla.', 'is-paid');
  if (demoPayBtn) demoPayBtn.style.display = 'none';
  if (sendPushBtn) sendPushBtn.disabled = true;
  showToast('Pago CoDi confirmado. Tu canción ya está en la pantalla.', 'success');
}

if (demoPayBtn) {
  demoPayBtn.addEventListener('click', async () => {
    if (demoPayInFlight || !currentOrderId) return;
    const orderId = currentOrderId;
    const sessionId = modalSessionId;
    demoPayInFlight = true;
    setButtonLoading(demoPayBtn, true, 'Confirmando...');

    try {
      const res = await fetch(`/api/codi/demo-pay/${encodeURIComponent(orderId)}`, {
        method: 'POST'
      });
      const data = await parseJsonSafe(res);
      if (sessionId !== modalSessionId || currentOrderId !== orderId) return;
      if (res.ok) {
        handleOrderPaid(orderId, sessionId);
      } else {
        const msg = data.error || 'No se pudo confirmar el pago demo';
        setModalStatus(msg, 'is-error');
        showToast(msg, 'error');
      }
    } catch (_) {
      if (sessionId !== modalSessionId || currentOrderId !== orderId) return;
      const msg = 'Error de conexión al confirmar el pago demo';
      setModalStatus(msg, 'is-error');
      showToast(msg, 'error');
    } finally {
      demoPayInFlight = false;
      setButtonLoading(demoPayBtn, false);
    }
  });
}

if (closeModalBtn) {
  closeModalBtn.addEventListener('click', closePaymentModal);
}

if (paymentModal) {
  paymentModal.addEventListener('click', (e) => {
    if (e.target === paymentModal) {
      closePaymentModal();
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && paymentModal && paymentModal.classList.contains('open')) {
    closePaymentModal();
  }
});

if (searchInputEl) {
  searchInputEl.addEventListener('input', (e) => {
    const q = e.target.value;
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    if (!q.trim()) {
      renderHistory();
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = null;
      searchYouTubeSongs(q);
    }, 420);
  });

  searchInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchTimer) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      searchYouTubeSongs(searchInputEl.value);
    }
  });
}

// WebSocket en vivo con reconexión exponencial acotada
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
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  setConnectionBannerVisible(false);
  const errText = message || 'Esta sala no existe o ya no está disponible.';
  if (modeBadgeEl) {
    modeBadgeEl.textContent = 'Sala no encontrada';
    modeBadgeEl.className = 'badge badge-demo';
  }
  if (nowPlayingCardEl) {
    nowPlayingCardEl.classList.remove('is-playing');
  }
  if (nowPlayingTitleEl) {
    nowPlayingTitleEl.textContent = 'Sala no encontrada';
  }
  if (nowPlayingMetaEl) {
    nowPlayingMetaEl.textContent = errText;
  }
  if (songListEl) {
    currentDisplayedSongs = [];
    songListEl.innerHTML = `<div class="list-empty">${escapeHtml(errText)}</div>`;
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
      updateStateUI(msg.data);
    } else if (msg.type === 'theme' && msg.data?.theme) {
      if (window.RokoTheme) {
        window.RokoTheme.apply(msg.data.theme, { themeVersion: msg.data.themeVersion });
      }
    } else if (msg.type === 'event' && msg.event === 'payment_confirmed') {
      if (msg.data?.orderId && msg.data.orderId === currentOrderId) {
        handleOrderPaid(msg.data.orderId, modalSessionId);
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

const roomBannerEl = document.getElementById('roomBanner');
const roomBannerNameEl = document.getElementById('roomBannerName');
const roomPinBadgeEl = document.getElementById('roomPinBadge');
const roomPinModal = document.getElementById('roomPinModal');
const roomPinForm = document.getElementById('roomPinForm');
const roomPinInput = document.getElementById('roomPinInput');
const roomPinError = document.getElementById('roomPinError');
const roomPinSubmitBtn = document.getElementById('roomPinSubmitBtn');
const roomPinTitle = document.getElementById('roomPinTitle');
let roomPinVerified = Boolean(sessionStorage.getItem('rokopay_room_pin_' + roomSlug));

function openRoomPinModal(roomName) {
  if (!roomPinModal) return;
  if (roomName && roomPinTitle) roomPinTitle.textContent = `PIN de acceso · ${roomName}`;
  if (roomPinError) {
    roomPinError.textContent = '';
    roomPinError.classList.remove('is-visible');
  }
  if (roomPinInput) {
    roomPinInput.value = '';
  }
  roomPinModal.classList.add('open');
  roomPinModal.setAttribute('aria-hidden', 'false');
  setTimeout(() => roomPinInput && roomPinInput.focus(), 60);
}

if (roomPinForm) {
  roomPinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = (roomPinInput?.value || '').trim();
    if (!pin) return;
    if (roomPinError) {
      roomPinError.textContent = '';
      roomPinError.classList.remove('is-visible');
    }
    setButtonLoading(roomPinSubmitBtn, true, 'Verificando...');
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        if (roomPinError) {
          roomPinError.textContent = data.error || 'PIN de sala incorrecto';
          roomPinError.classList.add('is-visible');
        }
        return;
      }
      sessionStorage.setItem('rokopay_room_pin_' + roomSlug, pin);
      roomPinVerified = true;
      roomPinModal.classList.remove('open');
      roomPinModal.setAttribute('aria-hidden', 'true');
      showToast('Acceso a sala desbloqueado', 'success');
    } catch (_) {
      if (roomPinError) {
        roomPinError.textContent = 'Error de conexión al verificar PIN';
        roomPinError.classList.add('is-visible');
      }
    } finally {
      setButtonLoading(roomPinSubmitBtn, false);
    }
  });
}

function updateStateUI(state) {
  const queue = Array.isArray(state.queue) ? state.queue : [];

  if (state.room?.name) {
    if (roomSlug !== 'astralx') {
      document.title = `${state.room.name} — RokoPay`;
    }
    if (roomBannerEl && roomBannerNameEl) {
      roomBannerNameEl.textContent = `Sala · ${state.room.name}`;
      roomBannerEl.style.display = 'flex';
    }
  }
  if (roomPinBadgeEl) {
    roomPinBadgeEl.style.display = state.room?.hasUserPin ? 'inline-flex' : 'none';
  }

  if (state.room?.hasUserPin && !roomPinVerified) {
    openRoomPinModal(state.room.name);
  }

  if (state.pricing) {
    const normalPriceEl = document.querySelector('#tierNormal .tier-price');
    const vipPriceEl = document.querySelector('#tierPriority .tier-price');
    if (normalPriceEl && state.pricing.normal) {
      normalPriceEl.textContent = `$${Number(state.pricing.normal.amount).toFixed(2)} MXN`;
    }
    if (vipPriceEl && state.pricing.priority) {
      vipPriceEl.textContent = `$${Number(state.pricing.priority.amount).toFixed(2)} MXN`;
    }
  }

  if (state.theme && window.RokoTheme) {
    window.RokoTheme.apply(state.theme, { themeVersion: state.themeVersion });
  }

  if (state.pey && modeBadgeEl) {
    isDemoMode = state.pey.mode === 'demo';
    modeBadgeEl.textContent = isDemoMode ? 'Modo Demo' : 'CoDi En Vivo';
    modeBadgeEl.className = `badge ${isDemoMode ? 'badge-demo' : 'badge-live'}`;
  }

  if (nowPlayingCardEl) {
    nowPlayingCardEl.classList.toggle('is-playing', Boolean(state.nowPlaying));
  }

  if (state.nowPlaying) {
    nowPlayingTitleEl.textContent = `${state.nowPlaying.title}, ${state.nowPlaying.artist}`;
    nowPlayingMetaEl.textContent = `Pedida por ${state.nowPlaying.requestedBy}. En cola: ${queue.length}`;
  } else {
    nowPlayingTitleEl.textContent = 'Sin música en reproducción';
    nowPlayingMetaEl.textContent = `En cola: ${queue.length} canciones`;
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

renderHistory();
connectWS();
