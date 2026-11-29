'use strict';

// Verified at https://steamcommunity.com/id/waggynotfound/?xml=1 (public ID, not a secret).
const STEAM_ID = '76561199654862697';
const TOP = 5;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function steam(method, key, params = {}) {
  const url = new URL(`https://api.steampowered.com/IPlayerService/${method}/v1/`);
  url.search = new URLSearchParams({ steamid: STEAM_ID, ...params });
  // Never follow redirects with this header. Do not include Steam errors in logs or responses.
  const res = await fetch(url, { headers: { 'x-webapi-key': key }, redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw Error('Steam unavailable');
  const body = await res.json();
  if (!record(body?.response)) throw Error('Invalid response');
  return body.response;
}

function gamesList(response, expected) {
  if (expected === null) return null;
  if (expected === 0 && response.games === undefined) return [];
  return Array.isArray(response.games) && response.games.length === expected ? response.games : null;
}

function ranked(games, field) {
  const entries = [];
  for (const game of games) {
    const minutes = count(game?.[field]);
    if (minutes === null) return null;
    if (!minutes) continue;
    if (typeof game.name !== 'string') return null;
    const name = game.name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, 160);
    if (!name) return null;
    entries.push({ name, minutes });
  }
  return entries.sort((a, b) => b.minutes - a.minutes).slice(0, TOP);
}

function library(owned) {
  const gamesOwned = count(owned?.game_count);
  const result = { gamesOwned, hoursPlayed: null, mostPlayed: null };
  const games = gamesList(owned, gamesOwned);
  if (!games) return result;
  let minutes = 0;
  for (const game of games) {
    const value = count(game?.playtime_forever);
    if (value === null) return result;
    minutes += value;
  }
  // Some hidden-playtime libraries look like a nonempty library of never-played titles.
  if ((!minutes && games.length) || !Number.isSafeInteger(minutes)) return result;
  result.hoursPlayed = Math.round(minutes / 60 * 100) / 100;
  result.mostPlayed = ranked(games, 'playtime_forever');
  return result;
}

function activity(response, libraryVisible) {
  const games = gamesList(response, count(response?.total_count));
  if (!games || (!games.length && !libraryVisible)) return null;
  const rows = ranked(games, 'playtime_2weeks');
  return games.length && !rows?.length ? null : rows;
}

function failure(res, status, error) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ error });
}

// Vercel Node.js Function, not Edge. Use a non-owner/non-friend user key so Steam's
// account-specific permissions do not reveal games that a public visitor could not see.
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return failure(res, 405, 'unavailable');
  }
  const key = process.env.STEAM_API_KEY?.trim();
  if (!key) return failure(res, 503, 'not_configured');

  const results = await Promise.allSettled([
    steam('GetOwnedGames', key, { include_appinfo: '1', include_played_free_games: '1' }),
    steam('GetRecentlyPlayedGames', key),
    steam('GetSteamLevel', key)
  ]);
  const [owned, played, profile] = results.map(r => r.value);
  const { gamesOwned, hoursPlayed, mostPlayed } = library(owned);
  const recent = activity(played, hoursPlayed !== null);
  const level = count(profile?.player_level);
  if ([gamesOwned, recent, level].every(value => value === null)) {
    // Empty, successful Steam envelopes are the normal privacy response. An HTTP error,
    // malformed payload, timeout or invalid key is not evidence of privacy.
    const privateData = results.every(r => r.status === 'fulfilled') && !Object.keys(owned).length &&
      !Object.keys(profile).length && (!Object.keys(played).length || gamesList(played, count(played.total_count))?.length === 0);
    return failure(res, privateData ? 403 : 502, privateData ? 'private' : 'unavailable');
  }
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300');
  return res.status(200).json({ updatedAt: new Date().toISOString(), gamesOwned, hoursPlayed, level, mostPlayed, recent });
};
