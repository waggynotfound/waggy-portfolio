'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/steam-stats.js');
const fakeKey = 'dummy-for-offline-tests';
const envelope = response => ({ ok: true, json: async () => ({ response }) });

async function invoke(t, fixtures = {}, { method = 'GET', key = fakeKey } = {}) {
  // node --test runs this file in its own process. Never use an inherited key or real network.
  process.env.STEAM_API_KEY = key;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    const fixture = fixtures[url.pathname.split('/')[2]];
    if (fixture instanceof Error) throw fixture;
    return fixture ?? envelope({});
  });
  const res = {
    headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }
  };
  await handler({ method, query: { steamid: '456', url: 'https://invalid.example' } }, res);
  assert.ok(!JSON.stringify(res.body).includes(fakeKey));
  return { ...res, calls };
}

for (const [method, key, code, error] of [['GET', ' ', 503, 'not_configured'], ['POST', fakeKey, 405, 'unavailable'], ['HEAD', fakeKey, 405, 'unavailable']]) {
  test(`${method} ${code} makes no upstream request`, async t => {
    const r = await invoke(t, {}, { method, key });
    assert.equal(r.calls.length, 0);
    assert.equal(r.code, code);
    if (code === 405) assert.equal(r.headers.Allow, 'GET');
    assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.deepEqual(r.body, { error });
  });
}

test('fixed account and upstream, bounded requests, cache and exact success contract', async t => {
  const a = { name: 'A', appid: 123, playtime_forever: 480, playtime_2weeks: 10, other: 'discard' };
  const b = { name: 'B', playtime_forever: 62, playtime_2weeks: 60 };
  const r = await invoke(t, {
    GetOwnedGames: envelope({ game_count: 2, games: [b, a] }),
    GetRecentlyPlayedGames: envelope({ total_count: 2, games: [a, b] }),
    GetSteamLevel: envelope({ player_level: 12 })
  });
  assert.equal(r.code, 200);
  assert.equal(new Date(r.body.updatedAt).toISOString(), r.body.updatedAt);
  assert.match(r.headers['Cache-Control'], /s-maxage=300/);
  assert.deepEqual(r.body, { updatedAt: r.body.updatedAt, gamesOwned: 2, hoursPlayed: 9.03, level: 12,
    mostPlayed: [{ name: 'A', minutes: 480 }, { name: 'B', minutes: 62 }],
    recent: [{ name: 'B', minutes: 60 }, { name: 'A', minutes: 10 }] });
  assert.equal(r.calls.length, 3);
  for (const { url, options } of r.calls) {
    assert.equal(url.origin, 'https://api.steampowered.com');
    assert.equal(url.searchParams.get('steamid'), '76561199654862697');
    assert.ok(!url.href.includes(fakeKey));
    assert.equal(options.headers['x-webapi-key'], fakeKey);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('explicitly empty visible library and recent period are known zeros', async t => {
  const r = await invoke(t, { GetOwnedGames: envelope({ game_count: 0 }), GetRecentlyPlayedGames: envelope({ total_count: 0 }) });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { updatedAt: r.body.updatedAt, gamesOwned: 0, hoursPlayed: 0, level: null, mostPlayed: [], recent: [] });
});

for (const games of [[{ name: 'A' }], [{ name: 'A', playtime_forever: 0 }], [], [{ name: 'B', playtime_forever: '9' }]]) {
  test(`hidden, incomplete or invalid playtime is not zero: ${JSON.stringify(games)}`, async t => {
    const r = await invoke(t, { GetOwnedGames: envelope({ game_count: 1, games }), GetRecentlyPlayedGames: envelope({ total_count: 0 }) });
    assert.deepEqual(r.body, { updatedAt: r.body.updatedAt, gamesOwned: 1, hoursPlayed: null, level: null, mostPlayed: null, recent: null });
  });
}

test('level remains available when game details are private', async t => {
  const r = await invoke(t, { GetSteamLevel: envelope({ player_level: 0 }) });
  assert.deepEqual(r.body, { updatedAt: r.body.updatedAt, gamesOwned: null, hoursPlayed: null, level: 0, mostPlayed: null, recent: null });
});

test('private responses are not reported as empty game lists', async t => {
  const r = await invoke(t);
  assert.equal(r.code, 403);
  assert.deepEqual(r.body, { error: 'private' });
  assert.equal(r.headers['Cache-Control'], 'no-store');
});

for (const [name, invalid] of Object.entries({
  forbidden: { ok: false, status: 403 }, throttled: { ok: false, status: 429 }, timeout: Error(fakeKey),
  malformed: { ok: true, json: async () => ({ message: fakeKey }) }, notJSON: { ok: true, json: async () => { throw Error(fakeKey); } }
})) {
  test(`${name} is not private; does not disclose upstream errors`, async t => {
    const r = await invoke(t, { GetOwnedGames: invalid });
    assert.equal(r.code, 502);
    assert.deepEqual(r.body, { error: 'unavailable' });
    assert.equal(r.headers['Cache-Control'], 'no-store');
  });
}

test('an ambiguous empty recent period alone does not make a private profile public', async t => {
  const r = await invoke(t, { GetRecentlyPlayedGames: envelope({ total_count: 0, games: [] }) });
  assert.equal(r.code, 403);
  assert.deepEqual(r.body, { error: 'private' });
});

test('independently usable recent activity survives library failure', async t => {
  const r = await invoke(t, { GetOwnedGames: Error('offline'), GetRecentlyPlayedGames: envelope({ total_count: 1, games: [{ name: ' Test\u0000 ', playtime_2weeks: 18 }] }) });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { updatedAt: r.body.updatedAt, gamesOwned: null, hoursPlayed: null, level: null, mostPlayed: null, recent: [{ name: 'Test', minutes: 18 }] });
});
