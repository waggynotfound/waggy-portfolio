'use strict';

// Spotify OAuth2 Authorization Code flow - step 2: handle callback, exchange code for tokens,
// store them in HTTP-only cookies, then redirect back to the site.
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map(part => {
      const [key, ...valueParts] = part.split('=');
      return [key.trim(), valueParts.join('=')];
    })
  );
}

module.exports = async function handler(req, res) {
  const { code, state, error } = req.query || {};

  if (error) {
    res.writeHead(302, { Location: '/?spotify_error=' + encodeURIComponent(error) });
    res.end();
    return;
  }

  if (!code || !state) {
    res.writeHead(302, { Location: '/?spotify_error=missing_params' });
    res.end();
    return;
  }

  // Verify CSRF state
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.spotify_auth_state !== state) {
    res.writeHead(302, { Location: '/?spotify_error=invalid_state' });
    res.end();
    return;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  const redirectUri = 'https://waggynotfound.vercel.app/api/spotify-callback';

  if (!clientId || !clientSecret) {
    res.writeHead(302, { Location: '/?spotify_error=not_configured' });
    res.end();
    return;
  }

  try {
    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!tokenRes.ok) {
      res.writeHead(302, { Location: '/?spotify_error=token_exchange_failed' });
      res.end();
      return;
    }

    const tokenData = await tokenRes.json();

    // Store tokens in HTTP-only cookies
    const maxAge = tokenData.expires_in || 3600;
    const refreshMaxAge = 604800; // 7 days

    res.setHeader('Set-Cookie', [
      `spotify_access_token=${tokenData.access_token}; Path=/; HttpOnly; MaxAge=${maxAge}; SameSite=Lax`,
      `spotify_refresh_token=${tokenData.refresh_token || ''}; Path=/; HttpOnly; MaxAge=${refreshMaxAge}; SameSite=Lax`,
      'spotify_auth_state=; Path=/; HttpOnly; MaxAge=0; SameSite=Lax',
    ]);

    res.writeHead(302, { Location: '/#spotify' });
    res.end();
  } catch {
    res.writeHead(302, { Location: '/?spotify_error=token_exchange_failed' });
    res.end();
  }
};
