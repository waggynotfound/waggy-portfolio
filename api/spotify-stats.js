'use strict';

// Proxy for Spotify Web API. Uses Client Credentials flow to get an app access
// token server-side, so the browser never sees client_id/client_secret and
// CORS is not an issue.
//
// Personal listening data (your top artists, recently played, etc.) requires
// Spotify OAuth2 user authorization. This proxy supports public endpoints via
// Client Credentials (search, artist/track lookup). To add personal stats,
// extend this file to handle the Authorization Code flow with a redirect URI.

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID?.trim();
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET?.trim();

let cachedToken = null;
let tokenExpiresAt = 0;

async function failure(res, status, error) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error });
}

async function getAccessToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 60) {
    return cachedToken;
  }
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('not_configured');

  const credentials = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('Spotify token failed');
  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + (data.expires_in * 1000);
  return cachedToken;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return failure(res, 405, 'unavailable');
  }
  if (!CLIENT_ID || !CLIENT_SECRET) return failure(res, 503, 'not_configured');

  const { endpoint, ...params } = req.query || {};
  if (!endpoint) {
    return failure(res, 400, 'unavailable');
  }

  let token;
  try {
    token = await getAccessToken();
  } catch {
    return failure(res, 502, 'unavailable');
  }

  // Build the Spotify API URL. Endpoint is a path like /v1/search or /v1/artists/{id}
  const url = new URL(`https://api.spotify.com${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, value);
  }

  try {
    const upstream = await fetch(url.toString(), {
      headers: { 'Authorization': `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) throw new Error('Spotify request failed');
    const data = await upstream.json();
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
    return res.status(200).json(data);
  } catch {
    return failure(res, 502, 'unavailable');
  }
};
