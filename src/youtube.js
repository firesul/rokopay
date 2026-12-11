// Búsqueda real en YouTube sin requerir API Key (parseando ytInitialData)
// + soporte de links directos (YouTube, Spotify, Apple Music, SoundCloud, Deezer, Tidal) + ranking musical + caché

const searchCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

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
    const res = await fetch(oembedUrl);
    if (res.ok) {
      const data = await res.json();
      return {
        title: String(data.title || '').trim() || `Video de YouTube (${videoId})`,
        artist: String(data.author_name || '').trim() || 'YouTube'
      };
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
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
      }
    });
    if (res.ok) {
      const html = await res.text();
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
      const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(href)}`);
      if (res.ok) {
        const data = await res.json();
        title = String(data.title || '').trim();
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
      return JSON.parse(html.slice(start, end));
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

function scoreMusicResult(item, queryLower, originalIndex) {
  const titleLower = item.title.toLowerCase();
  const artistLower = item.artist.toLowerCase();
  let score = 20 - originalIndex;

  const isOfficialChannel =
    artistLower.endsWith(' - topic') ||
    artistLower.includes('vevo') ||
    artistLower.includes('official') ||
    artistLower.includes('oficial');

  if (isOfficialChannel) score += 18;

  if (
    titleLower.includes('official video') ||
    titleLower.includes('video oficial') ||
    titleLower.includes('official audio') ||
    titleLower.includes('audio oficial') ||
    titleLower.includes('official music video')
  ) {
    score += 14;
  }

  const isAlbumCoverAudio = titleLower.includes('cover audio') && isOfficialChannel;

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

async function searchYouTube(query) {
  const q = String(query || '').trim();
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
    const resolved = await resolveExternalMusicQuery(externalUrl);
    const searchStr = [resolved.title, resolved.artist].filter(Boolean).join(' ').trim();
    if (!searchStr) return [];
    return searchYouTube(searchStr);
  }

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.results;
  }

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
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

  searchCache.set(cacheKey, { ts: Date.now(), results: ranked });
  return ranked;
}

module.exports = {
  searchYouTube,
  extractYouTubeId,
  fetchYouTubeMeta,
  parseExternalMusicUrl
};
