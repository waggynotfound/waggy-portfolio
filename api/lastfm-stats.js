'use strict';

// Proxy for Last.fm read-only API calls. The API key lives on the server only,
// so the browser never sees it and same-origin fetching avoids CORS blocks.
const FM_KEY = process.env.LASTFM_API_KEY?.trim();
const FM_USER = 'waggynotfound';

async function failure(res, status, error) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return failure(res, 405, 'unavailable');
  }
  if (!FM_KEY) return failure(res, 503, 'not_configured');

  const { method, ...params } = req.query || {};
  if (!method) {
    return failure(res, 400, 'unavailable');
  }

  const query = new URLSearchParams({ method, user: FM_USER, api_key: FM_KEY, format: 'json', ...params });
  const url = 'https://ws.audioscrobbler.com/2.0/?' + query;

  try {
    const upstream = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) throw new Error('Last.fm request failed');
    const data = await upstream.json();
    if (!data || typeof data !== 'object' || 'error' in data) throw new Error('Last.fm data unavailable');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    return res.status(200).json(data);
  } catch {
    return failure(res, 502, 'unavailable');
  }
};
