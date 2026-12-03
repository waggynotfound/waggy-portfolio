# Live portfolio stats

After the project syncs, publish the updated site **including `spotify.js`, `platform-stats.js`, and the entire `api/` folder**. The HTML still has no build step; the Spotify and Steam API routes require a server. Do not deploy just the old HTML or use GitHub Pages alone.

## Connect Spotify on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` to Production (and Preview if you want it there). Get these from https://developer.spotify.com/dashboard — create an app and use its Client ID and Client Secret. Never paste them into chat, frontend JS, a public repo or an example file.
2. In your Spotify app dashboard (https://developer.spotify.com/dashboard), add this Redirect URI:
   `https://waggynotfound.vercel.app/api/spotify-callback`
   Then save the app.
3. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variables. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
4. To connect your personal Spotify account, visit:
   `https://waggynotfound.vercel.app/api/spotify-auth`
   Log in to Spotify and grant permissions. You'll be redirected back to the site and your stats will load.
5. On the deployed origin, open `/api/spotify-stats?endpoint=/v1/search?q=test&type=artist`: expect JSON with Spotify search results. `not_configured` = missing environment variables; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed.

## Connect Steam on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `STEAM_API_KEY` to Production (and Preview if you want it there). Use a Steam Web API key, not a Steam password or publisher key. If the key was previously shared, rotate it first at https://steamcommunity.com/dev/apikey. Never paste the replacement into chat, frontend JS, a public repo or an example file.
2. The endpoint is already pinned to `waggynotfound` (`76561199654862697`). For publicly displayable library and hours, check **Steam → Edit Profile → Privacy Settings → My profile / Game details** and the playtime privacy checkbox. Only publish what you actually want public. An owner/friend API key can see more than strangers; for public-only visibility, use a key from a separate non-friend account.
3. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variable. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
4. On the deployed origin, open `/api/steam-stats`: expect JSON with an `updatedAt` timestamp, game totals and rankings. `not_configured` = missing environment variable; `private` = no visible stats; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed. A local static preview will not run the function; use Vercel's development server for an end-to-end local preview.

## Data and refresh

- **Spotify** uses your `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` (server-side only). Personal listening stats (top artists, top tracks, recently played, followers) require OAuth2 user login via `/api/spotify-auth`. Tokens are stored in HTTP-only cookies and refreshed automatically. Public search/lookup works without login via Client Credentials.
- **Steam** requests owned games (including played free games), total library hours, level, lifetime ranking and recent playtime for Steam's **last 14 days**. The browser never receives the API key. Values that are hidden or unavailable appear as a dash, not as zero.
- Both panels refresh on load and about every five minutes while the tab is visible. During a temporary outage the current tab may retain an earlier response, marked with its original time. No sample stats are shown as live.

Run the adapter tests with `node --test tests/*.test.cjs` (Node 22+). The tests stub upstream APIs; they don't use your Spotify or Steam keys or contact real accounts.
