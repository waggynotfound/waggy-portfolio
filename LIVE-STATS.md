# Live portfolio stats

After the project syncs, publish the updated site **including `spotify.js`, `platform-stats.js`, and the entire `api/` folder**. The HTML still has no build step; the Spotify and Steam API routes require a server. Do not deploy just the old HTML or use GitHub Pages alone.

## Connect Spotify on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` to Production (and Preview if you want it there). Get these from https://developer.spotify.com/dashboard — create an app and use its Client ID and Client Secret. Never paste them into chat, frontend JS, a public repo or an example file.
2. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variables. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
3. On the deployed origin, open `/api/spotify-stats?endpoint=/v1/search&q=waggynotfound&type=artist`: expect JSON with Spotify search results. `not_configured` = missing environment variables; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed. A local static preview will not run the function; use Vercel's development server for an end-to-end local preview.

**Important:** Spotify's Web API requires OAuth2 user authorization for personal listening data (your top artists, top tracks, recently played, followers count). The `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` above use the **Client Credentials flow**, which only supports public endpoints (search, artist/track lookup). To show your personal Spotify stats, you'd need to add the **Authorization Code flow** with a redirect URI (e.g. `/api/spotify-callback`) and have you log in to Spotify to grant permissions. Let me know if you want to set that up.

## Connect Steam on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `STEAM_API_KEY` to Production (and Preview if you want it there). Use a Steam Web API key, not a Steam password or publisher key. If the key was previously shared, rotate it first at https://steamcommunity.com/dev/apikey. Never paste the replacement into chat, frontend JS, a public repo or an example file.
2. The endpoint is already pinned to `waggynotfound` (`76561199654862697`). For publicly displayable library and hours, check **Steam → Edit Profile → Privacy Settings → My profile / Game details** and the playtime privacy checkbox. Only publish what you actually want public. An owner/friend API key can see more than strangers; for public-only visibility, use a key from a separate non-friend account.
3. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variable. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
4. On the deployed origin, open `/api/steam-stats`: expect JSON with an `updatedAt` timestamp, game totals and rankings. `not_configured` = missing environment variable; `private` = no visible stats; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed. A local static preview will not run the function; use Vercel's development server for an end-to-end local preview.

## Data and refresh

- **Spotify** uses your `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` (server-side only) for public API access via Client Credentials. Personal listening stats require OAuth2 user authorization (not yet configured). The small Now Playing widget polls Spotify every 20 seconds via `/api/spotify-stats`.
- **Steam** requests owned games (including played free games), total library hours, level, lifetime ranking and recent playtime for Steam's **last 14 days**. The browser never receives the API key. Values that are hidden or unavailable appear as a dash, not as zero.
- Both panels refresh on load and about every five minutes while the tab is visible. During a temporary outage the current tab may retain an earlier response, marked with its original time. No sample stats are shown as live.

Run the adapter tests with `node --test tests/*.test.cjs` (Node 22+). The tests stub upstream APIs; they don't use your Spotify or Steam keys or contact real accounts.
