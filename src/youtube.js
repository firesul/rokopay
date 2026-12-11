// Búsqueda real en YouTube sin requerir API Key (parseando ytInitialData) + ranking musical + caché

const searchCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function extractYouTubeId(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const match = str.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
  );
  return match ? match[1] : null;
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
  // Empieza respetando ligeramente el orden original de YouTube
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

  // En YouTube, "(Cover Audio)" de canales VEVO significa portada del álbum + audio original, no un cover amateur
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

  // Si el usuario pegó directamente un enlace de YouTube
  const directId = extractYouTubeId(q);
  if (directId) {
    return [
      {
        id: `yt-${directId}`,
        youtubeId: directId,
        title: `Video de YouTube (${directId})`,
        artist: 'YouTube',
        duration: '',
        thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`
      }
    ];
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

module.exports = { searchYouTube, extractYouTubeId };
