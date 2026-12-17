// Gestión de catálogo, cola de reproducción multi-sala en tiempo real, prioridad VIP y persistencia Neon
const crypto = require('crypto');
const db = require('./db');

const DEFAULT_CATALOG = [
  { id: 'song-1', title: 'La Chona', artist: 'Los Tucanes de Tijuana', durationSec: 205, youtubeId: '5w3Q6eC0R2E', coverColor: '#ff5a1f', genre: 'Fiesta' },
  { id: 'song-2', title: 'El Sonidito', artist: 'Hechizeros Band', durationSec: 210, youtubeId: 'x47NYUbtYb0', coverColor: '#10b981', genre: 'Cumbia' },
  { id: 'song-3', title: 'Eres', artist: 'Café Tacvba', durationSec: 268, youtubeId: '98Akpf1ph2o', coverColor: '#f59e0b', genre: 'Rock MX' }
];

const DEFAULT_PRICING = {
  normal: { label: 'Normal', amount: 0.01, priority: false },
  priority: { label: 'Prioridad VIP', amount: 0.05, priority: true }
};

const DEFAULT_THEME = {
  preset: 'rokopay',
  bg: '#0a0a0c',
  surface: '#131316',
  accent: '#ff5a1f',
  secondary: '#10b981',
  text: '#f5f5f7',
  bgStyle: 'dots-reactive',
  dotDensity: 'normal',
  watermarkMode: 'name',
  watermarkText: '',
  watermarkLogo: ''
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_BG_STYLES = new Set([
  'dots-reactive',
  'notes-reactive',
  'vinyl-reactive',
  'dots-static',
  'pulse-grid',
  'clean'
]);
const ALLOWED_DOT_DENSITY = new Set(['subtle', 'normal', 'vivid']);
const ALLOWED_WATERMARK_MODES = new Set(['name', 'logo', 'none']);

function hasValidImageMagicBytes(mime, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (mime === 'png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  }
  if (mime === 'jpeg' || mime === 'jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF'
      && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function normalizeWatermarkLogo(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const dataMatch = trimmed.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (dataMatch && trimmed.length <= 160000) {
    try {
      const buf = Buffer.from(dataMatch[2], 'base64');
      if (hasValidImageMagicBytes(dataMatch[1], buf)) {
        return trimmed;
      }
    } catch {
      return '';
    }
    return '';
  }
  if (trimmed.length <= 512 && !/[\u0000-\u001F\u007F]/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const normalized = parsed.toString();
        if (normalized.length <= 512) return normalized;
      }
    } catch (_) {
      return '';
    }
  }
  return '';
}

function normalizeTheme(raw = {}) {
  const t = raw && typeof raw === 'object' ? raw : {};
  return {
    preset: typeof t.preset === 'string' && t.preset.trim() ? t.preset.trim().slice(0, 32) : DEFAULT_THEME.preset,
    bg: HEX_COLOR_RE.test(t.bg || '') ? t.bg.toLowerCase() : DEFAULT_THEME.bg,
    surface: HEX_COLOR_RE.test(t.surface || '') ? t.surface.toLowerCase() : DEFAULT_THEME.surface,
    accent: HEX_COLOR_RE.test(t.accent || '') ? t.accent.toLowerCase() : DEFAULT_THEME.accent,
    secondary: HEX_COLOR_RE.test(t.secondary || '') ? t.secondary.toLowerCase() : DEFAULT_THEME.secondary,
    text: HEX_COLOR_RE.test(t.text || '') ? t.text.toLowerCase() : DEFAULT_THEME.text,
    bgStyle: ALLOWED_BG_STYLES.has(t.bgStyle) ? t.bgStyle : DEFAULT_THEME.bgStyle,
    dotDensity: ALLOWED_DOT_DENSITY.has(t.dotDensity) ? t.dotDensity : DEFAULT_THEME.dotDensity,
    watermarkMode: ALLOWED_WATERMARK_MODES.has(t.watermarkMode) ? t.watermarkMode : DEFAULT_THEME.watermarkMode,
    watermarkText: typeof t.watermarkText === 'string' ? t.watermarkText.trim().slice(0, 60) : '',
    watermarkLogo: normalizeWatermarkLogo(t.watermarkLogo)
  };
}

function computeThemeVersion(theme) {
  const normalized = normalizeTheme(theme);
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex')
    .slice(0, 16);
}

const MAX_SEEN_TX_IDS = 2000;

class RokoQueue {
  #adminPin;
  #userPin;

  constructor(roomConfig = {}) {
    this.slug = roomConfig.slug || 'astralx';
    this.name = roomConfig.name || 'RokoPay · AstralX';
    this.venueType = roomConfig.venueType || 'Sala Principal';
    this.#adminPin = String(roomConfig.adminPin || '1234');
    this.#userPin = String(roomConfig.userPin || '');
    this.pricing = {
      normal: { label: 'Normal', amount: Number(roomConfig.normalPrice) || 0.01, priority: false },
      priority: { label: 'Prioridad VIP', amount: Number(roomConfig.vipPrice) || 0.05, priority: true }
    };
    this.theme = normalizeTheme(roomConfig.theme);
    this.themeVersion = computeThemeVersion(this.theme);
    this.catalog = [...DEFAULT_CATALOG];
    this.queue = [];
    this.nowPlaying = null;
    this.history = [];
    this.totalRevenue = Number(roomConfig.totalRevenue) || 0;
    this.totalSongsPaid = Number(roomConfig.totalSongsPaid) || 0;
    this.seenTransactionIds = new Set();
    this.listeners = new Set();
  }

  getAdminPin() {
    return this.#adminPin;
  }

  getUserPin() {
    return this.#userPin;
  }

  hasUserPin() {
    return Boolean(this.#userPin);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    const state = this.getState({ includeTheme: false });
    for (const fn of this.listeners) {
      fn(state);
    }
  }

  updatePricing({ normalPrice, vipPrice }) {
    this.pricing.normal.amount = Number(normalPrice);
    this.pricing.priority.amount = Number(vipPrice);
    this.notify();
  }

  updateTheme(themePatch) {
    this.theme = normalizeTheme({ ...this.theme, ...(themePatch || {}) });
    this.themeVersion = computeThemeVersion(this.theme);
    return this.theme;
  }

  hydrateFromSnapshot(snapshot) {
    if (!snapshot) return;
    if (snapshot.room) {
      this.name = snapshot.room.name;
      this.venueType = snapshot.room.venueType || this.venueType;
      if (snapshot.room.adminPin) this.#adminPin = String(snapshot.room.adminPin);
      this.#userPin = String(snapshot.room.userPin || '');
      this.pricing.normal.amount = Number(snapshot.room.normalPrice) || 0.01;
      this.pricing.priority.amount = Number(snapshot.room.vipPrice) || 0.05;
      if (snapshot.room.theme && Object.keys(snapshot.room.theme).length > 0) {
        this.theme = normalizeTheme(snapshot.room.theme);
        this.themeVersion = computeThemeVersion(this.theme);
      }
    }
    if (snapshot.stats) {
      this.totalRevenue = Number(snapshot.stats.totalRevenue) || 0;
      this.totalSongsPaid = Number(snapshot.stats.totalSongsPaid) || 0;
    }
    this.queue = [];
    this.nowPlaying = null;
    for (const row of snapshot.activeRows || []) {
      const entry = {
        queueId: row.id,
        orderId: row.id,
        songId: row.songId || `yt-${row.youtubeId}`,
        title: row.title,
        artist: row.artist,
        youtubeId: row.youtubeId,
        coverColor: '#ff5a1f',
        durationSec: 210,
        requestedBy: row.requestedBy || 'Anónimo',
        amount: Number(row.amount) || 0.01,
        priority: Boolean(row.priority),
        transactionId: row.transactionId || null,
        addedAt: row.paidAt || new Date().toISOString()
      };
      if (entry.transactionId) this._rememberTx(entry.transactionId);
      if (row.queueStatus === 'PLAYING' && !this.nowPlaying) {
        this.nowPlaying = { ...entry, startedAt: Date.now() };
      } else {
        this.queue.push(entry);
      }
    }
  }

  getCatalog(query = '') {
    const q = query.trim().toLowerCase();
    if (!q) return this.catalog;
    return this.catalog.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q)
    );
  }

  findSong(songId) {
    return this.catalog.find((s) => s.id === songId) || null;
  }

  _rememberTx(txId) {
    this.seenTransactionIds.add(txId);
    if (this.seenTransactionIds.size > MAX_SEEN_TX_IDS) {
      const oldest = this.seenTransactionIds.values().next().value;
      this.seenTransactionIds.delete(oldest);
    }
  }

  enqueuePaidSong({ orderId, songId, title, artist, youtubeId, coverColor, requestedBy, amount, priority, transactionId }) {
    const cleanTxId = transactionId ? String(transactionId).trim() : null;
    if (cleanTxId && this.seenTransactionIds.has(cleanTxId)) {
      return null;
    }
    if (cleanTxId) {
      this._rememberTx(cleanTxId);
    }

    const baseSong = this.findSong(songId);
    const entry = {
      queueId: orderId || `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      orderId: orderId || null,
      songId: songId || `custom-${Date.now()}`,
      title: title || baseSong?.title || 'Canción solicitada',
      artist: artist || baseSong?.artist || 'Artista invitado',
      youtubeId: youtubeId || baseSong?.youtubeId || '5w3Q6eC0R2E',
      coverColor: coverColor || baseSong?.coverColor || '#ff5a1f',
      durationSec: baseSong?.durationSec || 210,
      requestedBy: (requestedBy || 'Anónimo').slice(0, 24),
      amount: Number(amount) || 0.01,
      priority: Boolean(priority),
      transactionId: cleanTxId,
      addedAt: new Date().toISOString()
    };

    this.totalRevenue = Number((this.totalRevenue + entry.amount).toFixed(2));
    this.totalSongsPaid += 1;

    let queueStatus = 'WAITING';
    if (!this.nowPlaying) {
      this.nowPlaying = { ...entry, startedAt: Date.now() };
      queueStatus = 'PLAYING';
    } else if (entry.priority) {
      const firstNormalIdx = this.queue.findIndex((item) => !item.priority);
      if (firstNormalIdx === -1) {
        this.queue.push(entry);
      } else {
        this.queue.splice(firstNormalIdx, 0, entry);
      }
    } else {
      this.queue.push(entry);
    }

    this.notify();
    return { entry, queueStatus };
  }

  skipCurrent() {
    const finished = this.nowPlaying;
    if (finished) {
      this.history.unshift({ ...finished, finishedAt: new Date().toISOString() });
      if (this.history.length > 15) this.history.pop();
      if (finished.orderId) {
        db.setQueueStatusDb(finished.orderId, 'DONE').catch(() => {});
      }
    }
    const next = this.queue.shift() || null;
    this.nowPlaying = next ? { ...next, startedAt: Date.now() } : null;
    if (next && next.orderId) {
      db.setQueueStatusDb(next.orderId, 'PLAYING').catch(() => {});
    }
    this.notify();
    return this.nowPlaying;
  }

  clearQueue() {
    this.queue = [];
    this.nowPlaying = null;
    db.clearRoomQueueDb(this.slug).catch(() => {});
    this.notify();
  }

  getState({ includeTheme = false } = {}) {
    const state = {
      room: {
        slug: this.slug,
        name: this.name,
        venueType: this.venueType,
        hasUserPin: Boolean(this.#userPin)
      },
      nowPlaying: this.nowPlaying,
      queue: this.queue,
      history: this.history.slice(0, 5),
      stats: {
        totalRevenue: this.totalRevenue,
        totalSongsPaid: this.totalSongsPaid,
        queueLength: this.queue.length
      },
      pricing: this.pricing,
      themeVersion: this.themeVersion
    };
    if (includeTheme) {
      state.theme = this.theme;
    }
    return state;
  }
}

class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.loading = new Map();
  }

  async getOrCreateQueue(slug = 'astralx') {
    const cleanSlug = String(slug || 'astralx').toLowerCase().trim() || 'astralx';
    if (this.rooms.has(cleanSlug)) {
      return this.rooms.get(cleanSlug);
    }

    if (this.loading.has(cleanSlug)) {
      return this.loading.get(cleanSlug);
    }

    const loadPromise = (async () => {
      if (db.isDbEnabled()) {
        const snapshot = await db.loadRoomSnapshot(cleanSlug);
        if (!snapshot) return null;
        const q = new RokoQueue({ slug: cleanSlug });
        q.hydrateFromSnapshot(snapshot);
        this.rooms.set(cleanSlug, q);
        return q;
      }

      if (cleanSlug === 'astralx') {
        const q = new RokoQueue({ slug: 'astralx' });
        this.rooms.set('astralx', q);
        return q;
      }
      return null;
    })();

    this.loading.set(cleanSlug, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.loading.delete(cleanSlug);
    }
  }

  createInMemoryQueue(roomConfig) {
    const q = new RokoQueue(roomConfig);
    this.rooms.set(q.slug, q);
    return q;
  }
}

module.exports = { RokoQueue, RoomManager, PRICING: DEFAULT_PRICING, DEFAULT_THEME, normalizeTheme, computeThemeVersion };
