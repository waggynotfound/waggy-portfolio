const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'lastfm.js'), 'utf8');

function setup(fixtures, timers = {}) {
  const calls = [];
  const context = { window: {}, URLSearchParams, AbortController, setTimeout, clearTimeout, ...timers };
  context.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://ws.audioscrobbler.com');
    const method = url.searchParams.get('method');
    calls.push([method, url.searchParams.get('limit'), url.searchParams.get('period')]);
    const value = fixtures[method];
    if (value instanceof Function) return value(options.signal);
    if (!value) throw new Error('Offline');
    return { ok: true, json: async () => value };
  };
  vm.runInNewContext(code, context);
  return { api: context.window.WaggyLastFm, calls };
}

const info = 'user.getinfo', artists = 'user.gettopartists', tracks = 'user.gettoptracks';
const plain = value => JSON.parse(JSON.stringify(value));

test('reads exact contract, refreshes on subsequent reads, and preserves hero endpoint', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({ name: `Artist ${i}`, playcount: `${100-i}` }));
  const fixtures = {
    [info]: { user: { playcount: '700', registered: { unixtime: '946684800' } } },
    [artists]: { topartists: { artist: rows, '@attr': { total: '81' } } },
    [tracks]: { toptracks: { track: [{ name: 'A song', artist: { name: 'An artist' } }] } },
    'user.getrecenttracks': { recenttracks: { track: [{ '@attr': { nowplaying: 'true' } }] } }
  };
  const { api, calls } = setup(fixtures);
  const first = plain(await api.getStats());
  assert.equal(new Date(first.updatedAt).toISOString(), first.updatedAt);
  assert.deepEqual(first, { updatedAt: first.updatedAt, scrobbles: 700, artists: 81, since: 2000,
    topArtists: rows.slice(0, 5).map(r => ({ name: r.name, plays: +r.playcount })),
    topTracks: [{ name: 'A song', artist: 'An artist' }] });
  assert.deepEqual(calls, [[info,null,null],[artists,'5','overall'],[tracks,'5','7day']]);
  fixtures[info].user.playcount = '701';
  await new Promise(resolve => setTimeout(resolve, 5));
  const next = await api.getStats();
  assert.equal(next.scrobbles, 701);
  assert.ok(next.updatedAt > first.updatedAt);
  assert.deepEqual(await api.getRecentTracks(), fixtures['user.getrecenttracks']);
  assert.deepEqual(calls.at(-1), ['user.getrecenttracks','1',null]);
});

test('genuine zero counts and empty charts are successful reads', async () => {
  const { api } = setup({ [info]: { user: { playcount: '0', artist_count: '0' } },
    [artists]: { topartists: { artist: [], '@attr': { total: '0' } } },
    [tracks]: { toptracks: { track: [], '@attr': { total: '0' } } } });
  const result = plain(await api.getStats());
  assert.deepEqual(result, { updatedAt: result.updatedAt, scrobbles: 0, artists: 0, since: null, topArtists: [], topTracks: [] });
});

test('private chart, malformed counts and missing rows do not become zero or empty', async () => {
  const { api } = setup({ [info]: { user: { artist_count: '190', playcount: '', registered: { unixtime: null } } },
    [artists]: { topartists: { artist: [{ name: 'Artist', playcount: null }] } }, [tracks]: { error: 17 } });
  const result = plain(await api.getStats());
  assert.deepEqual(result, { updatedAt: result.updatedAt, scrobbles: null, artists: 190, since: null, topArtists: null, topTracks: null });
});

test('rejects when all sources fail or have no usable fields', async () => {
  for (const fixtures of [{}, { [info]: () => ({ ok: false }), [artists]: { error: 29 }, [tracks]: { toptracks: {} } }]) {
    await assert.rejects(setup(fixtures).api.getStats(), /No Last.fm stats/);
  }
});

test('each hanging read is aborted within the timeout', async () => {
  let aborted = 0;
  const hang = signal => new Promise((_, reject) => signal.addEventListener('abort', () => { aborted++; reject(new Error('Aborted')); }));
  const { api } = setup({ [info]: hang, [artists]: hang, [tracks]: hang }, {
    setTimeout(fn, ms) { assert.ok(ms > 0 && ms <= 10000); return setTimeout(fn, 1); }
  });
  await assert.rejects(api.getStats(), /No Last.fm stats/);
  assert.equal(aborted, 3);
});
