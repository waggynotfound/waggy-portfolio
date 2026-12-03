'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'spotify.js'), 'utf8');

function setup(fixtures, timers = {}) {
  const calls = [];
  const context = { window: {}, URLSearchParams, AbortController, setTimeout, clearTimeout, ...timers };
  context.fetch = async (input, options) => {
    const url = new URL(input, 'http://localhost');
    assert.equal(url.pathname, '/api/spotify-stats');
    const endpoint = url.searchParams.get('endpoint');
    calls.push([endpoint, url.searchParams.get('q'), url.searchParams.get('type')]);
    const value = fixtures[endpoint];
    if (value instanceof Function) return value(options.signal);
    if (!value) throw new Error('Offline');
    return { ok: true, json: async () => value };
  };
  vm.runInNewContext(code, context);
  return { api: context.window.WaggySpotify, calls };
}

const plain = value => JSON.parse(JSON.stringify(value));

test('searches Spotify via same-origin proxy', async () => {
  const { api, calls } = setup({
    '/v1/search': { artists: { items: [{ name: 'Artist A', id: '1' }] } },
  });
  const result = plain(await api.search('artist', 'Artist A'));
  assert.deepEqual(result, { artists: { items: [{ name: 'Artist A', id: '1' }] } });
  assert.deepEqual(calls, [['/v1/search', 'Artist A', 'artist']]);
});

test('getStats requires OAuth2 user authorization', async () => {
  const { api } = setup({});
  await assert.rejects(api.getStats(), /OAuth2/);
});

test('getRecentTracks requires OAuth2 user authorization', async () => {
  const { api } = setup({});
  await assert.rejects(api.getRecentTracks(), /OAuth2/);
});

test('getArtist fetches artist by id', async () => {
  const { api, calls } = setup({
    '/v1/artists/123': { name: 'Artist X', id: '123', followers: { total: 5000 } },
  });
  const result = plain(await api.getArtist('123'));
  assert.equal(result.name, 'Artist X');
  assert.deepEqual(calls, [['/v1/artists/123', null, null]]);
});

test('getTrack fetches track by id', async () => {
  const { api, calls } = setup({
    '/v1/tracks/456': { name: 'Track Y', id: '456', artists: [{ name: 'Artist Z' }] },
  });
  const result = plain(await api.getTrack('456'));
  assert.equal(result.name, 'Track Y');
  assert.deepEqual(calls, [['/v1/tracks/456', null, null]]);
});
