# Live portfolio stats

After the project syncs, publish the updated site **including `lastfm.js`, `platform-stats.js`, and the entire `api/` folder**. The HTML still has no build step; the Last.fm and Steam API routes require a server. Do not deploy just the old HTML or use GitHub Pages alone.

## Connect Last.fm on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `LASTFM_API_KEY` to Production (and Preview if you want it there). Use your Last.fm API key (the public read-only application key, not a secret). If the key was previously shared in frontend code, rotate it first at https://www.last.fm/api/account. Never paste the key into chat, frontend JS, a public repo or an example file.
2. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variable. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
3. On the deployed origin, open `/api/lastfm-stats?method=user.getinfo`: expect JSON with Last.fm user data. `not_configured` = missing environment variable; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed. A local static preview will not run the function; use Vercel's development server for an end-to-end local preview.

## Connect Steam on Vercel

1. Open the portfolio project in Vercel → **Settings → Environment Variables**. Add `STEAM_API_KEY` to Production (and Preview if you want it there). Use a Steam Web API key, not a Steam password or publisher key. If the key was previously shared, rotate it first at https://steamcommunity.com/dev/apikey. Never paste the replacement into chat, frontend JS, a public repo or an example file.
2. The endpoint is already pinned to `waggynotfound` (`76561199654862697`). For publicly displayable library and hours, check **Steam → Edit Profile → Privacy Settings → My profile / Game details** and the playtime privacy checkbox. Only publish what you actually want public. An owner/friend API key can see more than strangers; for public-only visibility, use a key from a separate non-friend account.
3. Deploy the updated repo, or choose **Deployments → Redeploy** after changing the environment variable. Framework preset: Other. Root directory: the directory containing `index.html` AND `api/`. Leave the build command empty.
4. On the deployed origin, open `/api/steam-stats`: expect JSON with an `updatedAt` timestamp, game totals and rankings. `not_configured` = missing environment variable; `private` = no visible stats; `unavailable` = upstream/access problem. An HTML page or 404 means the function was not deployed. A local static preview will not run the function; use Vercel's development server for an end-to-end local preview.

## Data and refresh

- **Last.fm** uses your `LASTFM_API_KEY` (server-side only) for `waggynotfound`. All-time scrobbles, artist count, registration year, all-time artists and seven-day top tracks come from Last.fm. The small Now Playing widget still polls recent tracks every 20 seconds via `/api/lastfm-stats`.
- **Steam** requests owned games (including played free games), total library hours, level, lifetime ranking and recent playtime for Steam's **last 14 days**. The browser never receives the API key. Values that are hidden or unavailable appear as a dash, not as zero.
- Both panels refresh on load and about every five minutes while the tab is visible. Spotify remains linked; Last.fm, not Spotify, supplies the listening stats. During a temporary outage the current tab may retain an earlier response, marked with its original time. No sample stats are shown as live.

Run the adapter tests with `node --test tests/*.test.cjs` (Node 22+). The tests stub upstream APIs; they don't use your Steam key or contact real accounts.
