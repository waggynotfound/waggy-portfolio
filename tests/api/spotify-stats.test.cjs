'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/spotify-stats.js');
const fakeId = 'dummy-client-id';
const fakeSecret = 'dummy-client-secret';
const envelope = response => ({ ok: true, json: async () => ({ response }) });

async function invoke(t, fixtures = {}, { method = 'GET', id = fakeId, secret = fakeSecret } = {}) {
  // node --test runs this file in its own process. Never use an inherited key or real network.
  process.env.SPOTIFY_CLIENT_ID = id;
  process.env.SPOTIFY_CLIENT_SECRET = secret;
  const calls = [];
  let tokenCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    if (url.toString().includes('accounts.spotify.com/api/token')) {
      tokenCalls++;
      return { ok: true, json: async () => ({ access_token: 'test-token-' + tokenCalls, expires_in: 3600 }) };
    }
    const fixture = fixtures[url.pathname];
    if (fixture instanceof Error) throw fixture;
    return fixture ?? envelope({});
  });
  const res = {
    headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }
  };
  await handler({ method, query: { endpoint: '/v1/search', q: 'test', type: 'artist' } }, res);
  assert.ok(!JSON.stringify(res.body).includes(fakeSecret));
  return { ...res, calls, tokenCalls };
}

for (const [method, id, secret, code, error] of [
  ['GET', ' ', fakeSecret, 503, 'not_configured'],
  ['GET', fakeId, ' ', 503, 'not_configured'],
  ['POST', fakeId, fakeSecret, 405, 'unavailable'],
  ['HEAD', fakeId, fakeSecret, 405, 'unavailable'],
]) {
  test(`${method} ${code} makes no upstream request`, async t => {
    const r = await invoke(t, {}, { method, id, secret });
    assert.equal(r.calls.length, 0);
    assert.equal(r.code, code);
    if (code === 405) assert.equal(r.headers.Allow, 'GET');
    assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.deepEqual(r.body, { error });
  });
}

test('gets access token and proxies to Spotify, bounded request, cache and exact success contract', async t => {
  const r = await invoke(t, { '/v1/search': envelope({ artists: { items: [{ name: 'Artist A', id: '1' }] } }) });
  assert.equal(r.code, 200);
  assert.match(r.headers['Cache-Control'], /s-maxage=300/);
  assert.deepEqual(r.body, { response: { artists: { items: [{ name: 'Artist A', id: '1' }] } } });
  assert.equal(r.tokenCalls, 1);
  assert.equal(r.calls.length, 2); // token call + spotify call
  const spotifyCall = r.calls.find(c => c.url.toString().includes('api.spotify.com'));
  assert.ok(spotifyCall);
  assert.equal(spotifyCall.url.origin, 'https://api.spotify.com');
  assert.equal(spotifyCall.url.pathname, '/v1/search');
  assert.equal(spotifyCall.url.searchParams.get('q'), 'test');
  assert.equal(spotifyCall.url.searchParams.get('type'), 'artist');
  assert.equal(spotifyCall.options.headers.Authorization, 'Bearer test-token-1');
  assert.ok(spotifyCall.options.signal instanceof AbortSignal);
});

test('missing required endpoint returns 400', async t => {
  process.env.SPOTIFY_CLIENT_ID = fakeId;
  process.env.SPOTIFY_CLIENT_SECRET = fakeSecret;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async () => { calls.push(1); return envelope({}); });
  const res = {
    headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }
  };
  await handler({ method: 'GET', query: {} }, res);
  assert.equal(calls.length, 0);
  assert.equal(res.code, 400);
  assert.deepEqual(res.body, { error: 'unavailable' });
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

for (const [name, invalid] of Object.entries({
  forbidden: { ok: false, status: 403 }, throttled: { ok: false, status: 429 }, timeout: Error(fakeSecret),
  malformed: { ok: true, json: async () => ({ error: { status: 400, message: 'Bad request' } }) }, notJSON: { ok: true, json: async () => { throw Error(fakeSecret); } }
})) {
  test(`${name} upstream is reported as unavailable`, async t => {
    const r = await invoke(t, { '/v1/search': invalid });
    assert.equal(r.code, 502);
    assert.deepEqual(r.body, { error: 'unavailable' });
    assert.equal(r.headers['Cache-Control'], 'no-store');
  });
}
