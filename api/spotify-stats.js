'use strict';

// Proxy for Spotify Web API. Supports two auth modes:
// 1. Client Credentials (no user login) — public endpoints
// 2. Authorization Code (user logged in via /api/spotify-auth) — personal endpoints
//
// User access tokens are stored in HTTP-only cookies and auto-refreshed on expiry.
// Refresh tokens last much longer (typically 60+ days), so you rarely need to
// re-authenticate.

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID?.trim();
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET?.trim();

let cachedClientToken = null;
let clientTokenExpiresAt = 0;

function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map(part => {
      const eq = part.indexOf('=');
      if (eq === -1) return [part.trim(), ''];
      return [part.slice(0, eq).trim(), part.slice(eq + 1)];
    })
  );
}

async function failure(res, status, error) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error });
}

async function getClientAccessToken() {
  if (cachedClientToken && Date.now() < clientTokenExpiresAt - 60) {
    return cachedClientToken;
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
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('Spotify token failed');
  const data = await res.json();
  cachedClientToken = data.access_token;
  clientTokenExpiresAt = Date.now() + (data.expires_in * 1000);
  return cachedClientToken;
}

async function refreshAccessToken(refreshToken) {
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('not_configured');

  const credentials = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('Spotify token refresh failed');
  const data = await res.json();
  return { access_token: data.access_token, expires_in: data.expires_in };
}

const PERSONAL_ENDPOINTS = ['/v1/me/top/artists', '/v1/me/top/tracks', '/v1/me/player/recently-played'];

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

  const url = new URL(`https://api.spotify.com${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, value);
  }

  const isPersonal = PERSONAL_ENDPOINTS.includes(endpoint);

  // Read cookies
  const cookies = parseCookies(req.headers.cookie);
  let accessToken = cookies.spotify_access_token;
  let refreshToken = cookies.spotify_refresh_token || null;

  async function fetchSpotify(token) {
    return fetch(url.toString(), {
      headers: { 'Authorization': `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  }

  // 1. Try user access token if available
  if (accessToken) {
    let upstream = await fetchSpotify(accessToken);

    // 401: token expired — try refresh
    if (upstream.status === 401 && refreshToken) {
      try {
        const refreshed = await refreshAccessToken(refreshToken);
        accessToken = refreshed.access_token;
        res.setHeader('Set-Cookie', `spotify_access_token=${refreshed.access_token}; Path=/; HttpOnly; MaxAge=${refreshed.expires_in || 3600}; SameSite=Lax`);
        upstream = await fetchSpotify(accessToken);
      } catch {
        // Refresh failed — try client credentials as fallback for non-personal
        if (!isPersonal) {
          try {
            const clientToken = await getClientAccessToken();
            upstream = await fetchSpotify(clientToken);
          } catch {
            return failure(res, 502, 'unavailable');
          }
        } else {
          res.setHeader('Cache-Control', 'private, max-age=0');
          return res.status(200).json({});
        }
      }
    }

    if (upstream.ok) {
      const data = await upstream.json();
      res.setHeader('Cache-Control', 'private, max-age=0');
      return res.status(200).json(data);
    }

    // Non-401 error with user token
    if (!isPersonal) {
      try {
        const clientToken = await getClientAccessToken();
        upstream = await fetchSpotify(clientToken);
        if (upstream.ok) {
          const data = await upstream.json();
          res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
          return res.status(200).json(data);
        }
      } catch {}
    }
    return failure(res, 502, 'unavailable');
  }

  // 2. No user token — use client credentials
  if (!isPersonal) {
    try {
      const clientToken = await getClientAccessToken();
      const upstream = await fetchSpotify(clientToken);
      if (upstream.ok) {
        const data = await upstream.json();
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
        return res.status(200).json(data);
      }
    } catch {}
    return failure(res, 502, 'unavailable');
  }

  // Personal endpoint with no user token → empty data, not an error
  res.setHeader('Cache-Control', 'private, max-age=0');
  return res.status(200).json({});
};
