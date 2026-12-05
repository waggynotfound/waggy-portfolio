'use strict';

// Proxy for Spotify Web API. Supports two auth modes:
// 1. Client Credentials (no user login) — public endpoints: /v1/me, /v1/search, artist/track lookup
// 2. Authorization Code (user logged in via /api/spotify-auth) — personal endpoints:
//    /v1/me/top/artists, /v1/me/top/tracks, /v1/me/player/recently-played
//
// The browser sends cookies automatically (same-origin), so a logged-in user's
// access token is read from the spotify_access_token cookie.

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID?.trim();
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET?.trim();

let cachedClientToken = null;
let clientTokenExpiresAt = 0;

function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map(part => {
      const [key, ...valueParts] = part.split('=');
      return [key.trim(), valueParts.join('=')];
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
    signal: AbortSignal.timeout(8000),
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
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('Spotify token refresh failed');
  const data = await res.json();
  return { access_token: data.access_token, expires_in: data.expires_in };
}

// Personal endpoints that require OAuth2 user authorization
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

  // Build the Spotify API URL
  const url = new URL(`https://api.spotify.com${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, value);
  }

  const isPersonal = PERSONAL_ENDPOINTS.includes(endpoint);

  // Determine which token to use: user cookie first, then client credentials
  const cookies = parseCookies(req.headers.cookie);
  let token = cookies.spotify_access_token;
  let isUserToken = !!token;
  let refreshToken = cookies.spotify_refresh_token || null;

  if (!token) {
    // No user token — use client credentials
    try {
      token = await getClientAccessToken();
      isUserToken = false;
    } catch {
      return failure(res, 502, 'unavailable');
    }
  }

  // If personal endpoint but no user token, return empty data (not an error)
  if (isPersonal && !isUserToken) {
    res.setHeader('Cache-Control', 'private, max-age=0');
    return res.status(200).json({});
  }

  async function fetchWithToken(bearerToken) {
    return fetch(url.toString(), {
      headers: { 'Authorization': `Bearer ${bearerToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  }

  let upstream;
  try {
    upstream = await fetchWithToken(token);
  } catch {
    return failure(res, 502, 'unavailable');
  }

  // If 401 and we have a refresh token, try refreshing once
  if (upstream.status === 401 && isUserToken && refreshToken) {
    try {
      const refreshed = await refreshAccessToken(refreshToken);
      token = refreshed.access_token;
      upstream = await fetchWithToken(token);

      // Set the new access token cookie
      res.setHeader('Set-Cookie', `spotify_access_token=${token}; Path=/; HttpOnly; MaxAge=${refreshed.expires_in || 3600}; SameSite=Lax`);
    } catch {
      // Refresh failed — fall back to client credentials if not personal, otherwise return empty
      if (isPersonal) {
        res.setHeader('Cache-Control', 'private, max-age=0');
        return res.status(200).json({});
      }
      try {
        token = await getClientAccessToken();
        upstream = await fetchWithToken(token);
        if (!upstream.ok) return failure(res, 502, 'unavailable');
      } catch {
        return failure(res, 502, 'unavailable');
      }
    }
  }

  if (!upstream.ok) {
    if (upstream.status === 401 && isPersonal) {
      res.setHeader('Cache-Control', 'private, max-age=0');
      return res.status(200).json({});
    }
    return failure(res, 502, 'unavailable');
  }

  const data = await upstream.json();
  res.setHeader('Cache-Control', isUserToken ? 'private, max-age=0' : 'public, max-age=0, s-maxage=300');
  return res.status(200).json(data);
};
