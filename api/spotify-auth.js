'use strict';

// Spotify OAuth2 Authorization Code flow - step 1: redirect user to Spotify login
module.exports = async function handler(req, res) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  if (!clientId) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'not_configured' });
  }

  const redirectUri = 'https://waggynotfound.vercel.app/api/spotify-callback';
  const scope = 'user-read-recently-played user-top-read';
  const state = Math.random().toString(36).substring(2, 15);

  // CSRF protection: store state in a short-lived cookie
  res.setHeader('Set-Cookie', `spotify_auth_state=${state}; Path=/; HttpOnly; MaxAge=600; SameSite=Lax`);
  res.setHeader('Cache-Control', 'no-store');

  const authUrl = new URL('https://accounts.spotify.com/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', scope);
  authUrl.searchParams.set('state', state);

  res.writeHead(302, { Location: authUrl.toString() });
  res.end();
};
