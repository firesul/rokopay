// Gestión de catálogo, cola de reproducción en tiempo real y prioridad

const DEFAULT_CATALOG = [
  {
    id: 'song-1',
    title: 'La Chona',
    artist: 'Los Tucanes de Tijuana',
    durationSec: 205,
    youtubeId: '5w3Q6eC0R2E',
    coverColor: '#ff007a',
    genre: 'Fiesta'
  },
  {
    id: 'song-2',
    title: 'El Sonidito',
    artist: 'Hechizeros Band',
    durationSec: 210,
    youtubeId: 'x47NYUbtYb0',
    coverColor: '#00f5d4',
    genre: 'Cumbia'
  },
  {
    id: 'song-3',
    title: 'Eres',
    artist: 'Café Tacvba',
    durationSec: 268,
    youtubeId: '98Akpf1ph2o',
    coverColor: '#fee440',
    genre: 'Rock MX'
  },
  {
    id: 'song-4',
    title: 'Cómo Te Voy a Olvidar',
    artist: 'Los Ángeles Azules',
    durationSec: 256,
    youtubeId: 'n3B0z7hV2lQ',
    coverColor: '#9b5de5',
    genre: 'Cumbia'
  },
  {
    id: 'song-5',
    title: 'Lamento Boliviano',
    artist: 'Enanitos Verdes',
    durationSec: 223,
    youtubeId: 'khbDnL432wU',
    coverColor: '#00bbf9',
    genre: 'Rock'
  },
  {
    id: 'song-6',
    title: '17 Años',
    artist: 'Los Ángeles Azules',
    durationSec: 242,
    youtubeId: 'J1a2Q6x4N3E',
    coverColor: '#f15bb5',
    genre: 'Cumbia'
  },
  {
    id: 'song-7',
    title: 'Rayando el Sol',
    artist: 'Maná',
    durationSec: 254,
    youtubeId: 'AV-oX512u3E',
    coverColor: '#ff9f1c',
    genre: 'Rock MX'
  },
  {
    id: 'song-8',
    title: 'Querida',
    artist: 'Juan Gabriel',
    durationSec: 325,
    youtubeId: 'B5nX7g5n2mM',
    coverColor: '#e63946',
    genre: 'Clásicos'
  }
];

const PRICING = {
  normal: { label: 'Normal', amount: 0.01, priority: false },
  priority: { label: 'Prioridad VIP ⚡', amount: 0.05, priority: true }
};

class RokoQueue {
  constructor() {
    this.catalog = [...DEFAULT_CATALOG];
    this.queue = [];
    this.nowPlaying = null;
    this.history = [];
    this.totalRevenue = 0;
    this.totalSongsPaid = 0;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    const state = this.getState();
    for (const fn of this.listeners) {
      fn(state);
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

  /**
   * Agrega una canción pagada a la cola.
   * Si es prioridad, se inserta antes de las canciones normales (después de otras VIP ya en espera).
   */
  enqueuePaidSong({ songId, title, artist, youtubeId, coverColor, requestedBy, amount, priority, transactionId }) {
    const baseSong = this.findSong(songId);
    const entry = {
      queueId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      songId: songId || `custom-${Date.now()}`,
      title: title || baseSong?.title || 'Canción solicitada',
      artist: artist || baseSong?.artist || 'Artista invitado',
      youtubeId: youtubeId || baseSong?.youtubeId || '5w3Q6eC0R2E',
      coverColor: coverColor || baseSong?.coverColor || '#00f5d4',
      durationSec: baseSong?.durationSec || 210,
      requestedBy: (requestedBy || 'Anónimo').slice(0, 24),
      amount: Number(amount) || 0.01,
      priority: Boolean(priority),
      transactionId: transactionId || null,
      addedAt: new Date().toISOString()
    };

    this.totalRevenue = Number((this.totalRevenue + entry.amount).toFixed(2));
    this.totalSongsPaid += 1;

    if (!this.nowPlaying) {
      this.nowPlaying = { ...entry, startedAt: Date.now() };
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
    return entry;
  }

  skipCurrent() {
    if (this.nowPlaying) {
      this.history.unshift({ ...this.nowPlaying, finishedAt: new Date().toISOString() });
      if (this.history.length > 15) this.history.pop();
    }
    const next = this.queue.shift() || null;
    this.nowPlaying = next ? { ...next, startedAt: Date.now() } : null;
    this.notify();
    return this.nowPlaying;
  }

  getState() {
    return {
      nowPlaying: this.nowPlaying,
      queue: this.queue,
      history: this.history.slice(0, 5),
      stats: {
        totalRevenue: this.totalRevenue,
        totalSongsPaid: this.totalSongsPaid,
        queueLength: this.queue.length
      },
      pricing: PRICING
    };
  }
}

module.exports = { RokoQueue, PRICING };
