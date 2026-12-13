// Búsqueda real en YouTube sin requerir API Key (parseando ytInitialData)
// + soporte de links directos (YouTube, Spotify, Apple Music, SoundCloud, Deezer, Tidal) + ranking musical + caché

const searchCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const YT_SEARCH_TIMEOUT_MS = 8000;
const META_FETCH_TIMEOUT_MS = 6000;
const MAX_EXTERNAL_HTML_BYTES = 512 * 1024;

function setSearchCache(key, results) {
  const now = Date.now();
  for (const [k, entry] of searchCache) {
    if (now - entry.ts >= CACHE_TTL_MS) {
      searchCache.delete(k);
    }
  }
  if (searchCache.has(key)) {
    searchCache.delete(key);
  }
  while (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey === undefined) break;
    searchCache.delete(oldestKey);
  }
  searchCache.set(key, { ts: now, results });
}

async function parseJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

async function readTextWithLimit(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let received = 0;
  let output = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - received;
      if (remaining <= 0) break;
      if (value.byteLength > remaining) {
        output += decoder.decode(value.subarray(0, remaining), { stream: false });
        received = maxBytes;
        break;
      }
      output += decoder.decode(value, { stream: true });
      received += value.byteLength;
    }
    if (received < maxBytes) {
      output += decoder.decode();
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return output;
}

const ALLOWED_MUSIC_HOSTS = [
  'open.spotify.com',
  'spotify.com',
  'spotify.link',
  'music.apple.com',
  'soundcloud.com',
  'on.soundcloud.com',
  'm.soundcloud.com',
  'deezer.com',
  'www.deezer.com',
  'deezer.page.link',
  'tidal.com',
  'listen.tidal.com',
  'music.amazon.com',
  'music.amazon.com.mx'
];

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function extractYouTubeId(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const match = str.match(
    /(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
  );
  return match ? match[1] : null;
}

function parseExternalMusicUrl(input) {
  const str = String(input || '').trim();
  if (!/^https?:\/\//i.test(str)) return null;
  try {
    const parsed = new URL(str);
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_MUSIC_HOSTS.some(
      (h) => host === h || host.endsWith(`.${h}`)
    );
    return allowed ? parsed : null;
  } catch (_) {
    return null;
  }
}

async function fetchYouTubeMeta(videoId) {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(META_FETCH_TIMEOUT_MS)
    });
    if (res.ok) {
      const data = await parseJsonSafe(res);
      if (data && typeof data === 'object') {
        return {
          title: String(data.title || '').replace(/[\u0000-\u001F\u007F]/g, '').trim() || `Video de YouTube (${videoId})`,
          artist: String(data.author_name || '').replace(/[\u0000-\u001F\u007F]/g, '').trim() || 'YouTube'
        };
      }
    }
  } catch (_) {}
  return {
    title: `Video de YouTube (${videoId})`,
    artist: 'YouTube'
  };
}

function extractMetaTag(html, propertyOrName) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${propertyOrName}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${propertyOrName}["']`, 'i')
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) return decodeHtmlEntities(m[1]).trim();
  }
  return '';
}

async function resolveExternalMusicQuery(urlObj) {
  const href = urlObj.toString();
  const host = urlObj.hostname.toLowerCase();
  let title = '';
  let artist = '';

  try {
    const res = await fetch(href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(META_FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
      }
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && (contentType.includes('text/html') || contentType.includes('application/xhtml'))) {
      const html = await readTextWithLimit(res, MAX_EXTERNAL_HTML_BYTES);
      const ogTitle = extractMetaTag(html, 'og:title');
      const ogDesc = extractMetaTag(html, 'og:description');
      const htmlTitle = decodeHtmlEntities(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim();

      title = ogTitle || htmlTitle;
      if (/^(spotify\s*[–-]\s*web player|spotify|apple music|soundcloud|deezer|tidal)$/i.test(title)) {
        title = '';
      }

      if (host.includes('spotify')) {
        // og:description en Spotify suele ser: "Artista · Álbum · Song · Año"
        if (ogDesc && ogDesc.includes('·')) {
          artist = ogDesc.split('·')[0].trim();
        }
        title = title.replace(/\s*-\s*song and lyrics by.*$/i, '').replace(/\s*\|\s*Spotify$/i, '').trim();
      } else if (host.includes('apple.com')) {
        // Apple Music og:title suele ser "Canción by Artista on Apple Music" o "Canción de Artista"
        title = title.replace(/\s+on Apple Music$/i, '').replace(/\s+en Apple Music$/i, '').trim();
        const byMatch = title.match(/^(.+?)\s+(?:by|de)\s+(.+)$/i);
        if (byMatch) {
          title = byMatch[1].trim();
          artist = byMatch[2].trim();
        }
      } else if (host.includes('soundcloud')) {
        title = title.replace(/\s*\|\s*Listen online.*$/i, '').trim();
        const byMatch = title.match(/^(.+?)\s+by\s+(.+)$/i);
        if (byMatch) {
          title = byMatch[1].trim();
          artist = byMatch[2].trim();
        }
      } else {
        title = title.replace(/\s*[-|]\s*(Deezer|TIDAL|Amazon Music).*$/i, '').trim();
      }
    }
  } catch (_) {}

  // Respaldo oEmbed oficial de Spotify si la página HTML no trajo og:title
  if (!title && host.includes('spotify')) {
    try {
      const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(href)}`, {
        signal: AbortSignal.timeout(META_FETCH_TIMEOUT_MS)
      });
      if (res.ok) {
        const data = await parseJsonSafe(res);
        if (data && typeof data === 'object') {
          title = String(data.title || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
        }
      }
    } catch (_) {}
  }

  return { title, artist };
}

function extractInitialData(html) {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = idx + marker.length;
    const end = html.indexOf(';</script>', start);
    if (end !== -1) {
      try {
        return JSON.parse(html.slice(start, end));
      } catch (_) {
        continue;
      }
    }
  }
  return null;
}

function collectVideoRenderers(node, out = []) {
  if (!node || typeof node !== 'object' || out.length >= 22) return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out);
      if (out.length >= 22) break;
    }
    return out;
  }

  if (node.videoRenderer && node.videoRenderer.videoId) {
    const v = node.videoRenderer;
    const videoId = v.videoId;
    const title =
      v.title?.runs?.map((r) => r.text).join('') ||
      v.title?.simpleText ||
      'Video sin título';
    const artist =
      v.ownerText?.runs?.[0]?.text ||
      v.longBylineText?.runs?.[0]?.text ||
      'YouTube';
    const duration = v.lengthText?.simpleText || '';

    if (duration && !out.some((x) => x.youtubeId === videoId)) {
      out.push({
        id: `yt-${videoId}`,
        youtubeId: videoId,
        title,
        artist,
        duration,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      });
    }
    return out;
  }

  for (const key of Object.keys(node)) {
    collectVideoRenderers(node[key], out);
    if (out.length >= 22) break;
  }
  return out;
}

function parseDurationSec(durStr) {
  const parts = String(durStr || '').trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function scoreMusicResult(item, queryLower, originalIndex) {
  const titleLower = item.title.toLowerCase();
  const artistLower = item.artist.toLowerCase();
  let score = 20 - originalIndex;

  const isOfficialChannel =
    artistLower.endsWith(' - topic') ||
    artistLower.endsWith(' - tema') ||
    artistLower.includes('vevo') ||
    artistLower.includes('records') ||
    artistLower.includes('music') ||
    artistLower.includes('official') ||
    artistLower.includes('oficial');

  if (isOfficialChannel) score += 20;

  if (
    titleLower.includes('official video') ||
    titleLower.includes('video oficial') ||
    titleLower.includes('official audio') ||
    titleLower.includes('audio oficial') ||
    titleLower.includes('official music video') ||
    titleLower.includes('mtv unplugged') ||
    titleLower.includes('letra') ||
    titleLower.includes('lyrics')
  ) {
    score += 14;
  }

  // Duración típica de canción (1:00 - 8:30 min) vs videos largos / vlogs / podcasts
  const sec = parseDurationSec(item.duration);
  if (sec >= 60 && sec <= 510) score += 8;
  else if (sec > 720) score -= 24;

  const isAlbumCoverAudio = titleLower.includes('cover audio') && isOfficialChannel;

  const nonMusicTerms = [
    'cosas cotidianas', 'vlog', 'podcast', 'entrevista', 'interview',
    'storytime', 'rutina', 'routine', 'haul', 'unboxing', 'review',
    'gameplay', 'noticias', 'documental', 'sketch', 'comedia',
    'capitulo', 'capítulo', 'episodio', 'trailer', 'tráiler', 'resumen',
    'challenge', 'reto ', 'broma', 'prank', 'reaccionando'
  ];
  for (const term of nonMusicTerms) {
    if (titleLower.includes(term) && !queryLower.includes(term)) {
      score -= 36;
    }
  }

  const unwantedTerms = [
    { term: 'karaoke', penalty: 30 },
    { term: 'instrumental', penalty: 28 },
    { term: 'backing track', penalty: 30 },
    { term: 'tutorial', penalty: 30 },
    { term: 'acordes', penalty: 28 },
    { term: 'tabs', penalty: 25 },
    { term: 'reacción', penalty: 28 },
    { term: 'reaction', penalty: 28 },
    { term: '8d audio', penalty: 24 },
    { term: 'slowed', penalty: 22 },
    { term: 'sped up', penalty: 22 },
    { term: 'nightcore', penalty: 24 },
    { term: 'piano', penalty: 18 },
    { term: 'guitarra', penalty: 18 },
    { term: 'batería', penalty: 18 },
    { term: 'drum cover', penalty: 28 },
    { term: 'bass cover', penalty: 28 }
  ];

  for (const { term, penalty } of unwantedTerms) {
    if (titleLower.includes(term) && !queryLower.includes(term)) {
      score -= penalty;
    }
  }

  if (
    !isAlbumCoverAudio &&
    /\bcover\b/.test(titleLower) &&
    !queryLower.includes('cover')
  ) {
    score -= 26;
  }

  return score;
}

async function searchYouTube(query, depth = 0) {
  const q = String(query || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 220);
  if (!q) return [];

  // 1. Enlace directo de YouTube -> jalar título y canal reales vía oEmbed
  const directId = extractYouTubeId(q);
  if (directId) {
    const meta = await fetchYouTubeMeta(directId);
    return [
      {
        id: `yt-${directId}`,
        youtubeId: directId,
        title: meta.title,
        artist: meta.artist,
        duration: '',
        thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`
      }
    ];
  }

  // 2. Enlace de Spotify / Apple Music / SoundCloud / Deezer / Tidal -> extraer título/artista y buscar en YouTube
  const externalUrl = parseExternalMusicUrl(q);
  if (externalUrl) {
    if (depth >= 1) return [];
    const resolved = await resolveExternalMusicQuery(externalUrl);
    const searchStr = [resolved.title, resolved.artist].filter(Boolean).join(' ').trim();
    if (!searchStr) return [];
    return searchYouTube(searchStr, depth + 1);
  }

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) {
    if (Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.results;
    }
    searchCache.delete(cacheKey);
  }

  const wordCount = q.split(/\s+/).filter(Boolean).length;
  const hasMusicHint = /\b(musica|música|cancion|canción|song|audio|video|letra|lyrics|remix|live|en vivo|ft|feat|unplugged)\b/i.test(q);
  const ytQuery = wordCount <= 2 && !hasMusicHint ? `${q} musica` : q;

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(YT_SEARCH_TIMEOUT_MS),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
    }
  });

  if (!res.ok) {
    throw new Error(`YouTube search HTTP ${res.status}`);
  }

  const html = await res.text();
  const data = extractInitialData(html);
  if (!data) return [];

  const rawResults = collectVideoRenderers(data);
  const ranked = rawResults
    .map((item, idx) => ({ item, score: scoreMusicResult(item, cacheKey, idx) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
    .slice(0, 12);

  setSearchCache(cacheKey, ranked);
  return ranked;
}

module.exports = {
  searchYouTube,
  extractYouTubeId,
  fetchYouTubeMeta,
  parseExternalMusicUrl
};
