// Búsqueda real en YouTube sin requerir API Key (parseando ytInitialData) + caché en memoria

const searchCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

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
  if (!node || typeof node !== 'object' || out.length >= 12) return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out);
      if (out.length >= 12) break;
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
    if (out.length >= 12) break;
  }
  return out;
}

async function searchYouTube(query) {
  const q = String(query || '').trim();
  if (!q) return [];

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

  const results = collectVideoRenderers(data);
  searchCache.set(cacheKey, { ts: Date.now(), results });
  return results;
}

module.exports = { searchYouTube };
