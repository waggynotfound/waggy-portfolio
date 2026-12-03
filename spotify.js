/* Spotify data for the portfolio. Fetches via our own /api/spotify-stats proxy.
   Public endpoints (search, artist/track lookup) work with Client Credentials.
   Personal stats (top artists, top tracks, recently played) require OAuth2 user
   login — visit /api/spotify-auth to connect your Spotify account.
*/
(() => {
  "use strict";

  async function request(endpoint, params = {}) {
    const query = new URLSearchParams(params);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(
        "/api/spotify-stats?" + query.toString() + (query.toString() ? "&" : "") + "endpoint=" + encodeURIComponent(endpoint),
        { signal: controller.signal, cache: "no-store" }
      );
      if (!res.ok) throw new Error("Spotify request failed");
      const data = await res.json();
      if (!data || typeof data !== "object" || data.error) throw new Error("Spotify data unavailable");
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function count(value) {
    if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  const text = value => typeof value === "string" ? value.trim() : "";

  async function getStats() {
    // Personal endpoints require OAuth2 user login. If not connected, return
    // null values so the panel shows dashes instead of crashing.
    const [profile, topArtistsShort, topArtistsLong, topTracks] = await Promise.all([
      request("/v1/me").catch(() => null),
      request("/v1/me/top/artists", { limit: "5", time_range: "short_term" }).catch(() => null),
      request("/v1/me/top/artists", { limit: "1", time_range: "long_term" }).catch(() => null),
      request("/v1/me/top/tracks", { limit: "5", time_range: "short_term" }).catch(() => null)
    ]);

    const followers = count(profile?.followers?.total);
    const artists = count(topArtistsLong?.total) ?? count(topArtistsShort?.total) ?? followers ?? null;
    const since = 2018; // Spotify doesn't expose account creation date via Web API

    const topArtistsList = (topArtistsShort?.items || []).map(row => {
      const name = text(row?.name);
      // Spotify doesn't provide "minutes listened per artist" via its public API.
      // Using popularity score (0-100) instead as the metric.
      const popularity = count(row?.popularity);
      return name && popularity !== null ? { name, plays: popularity } : null;
    }).filter(Boolean);

    const topTracksList = (topTracks?.items || []).map(row => {
      const name = text(row?.name);
      const artist = text(row?.artists?.[0]?.name);
      return name && artist ? { name, artist } : null;
    }).filter(Boolean);

    if ([followers, artists, since, topArtistsList, topTracksList].every(value => value === null)) {
      throw new Error("Spotify not connected — visit /api/spotify-auth to link your account");
    }

    return {
      updatedAt: new Date().toISOString(),
      scrobbles: followers,
      artists,
      since,
      topArtists: topArtistsList.length ? topArtistsList : null,
      topTracks: topTracksList.length ? topTracksList : null,
    };
  }

  async function search(type, q, limit = 5) {
    const data = await request("/v1/search", { q, type, limit: String(limit) });
    return data;
  }

  async function getArtist(id) {
    return request(`/v1/artists/${id}`);
  }

  async function getTrack(id) {
    return request(`/v1/tracks/${id}`);
  }

  async function getRecentTracks() {
    const data = await request("/v1/me/player/recently-played", { limit: "1" });
    const items = data?.items || [];
    const item = items[0];
    if (!item) return { recenttracks: { track: [] } };

    const track = item.track;
    const playedAt = item.played_at;
    const nowPlaying = new Date(playedAt).getTime() > Date.now() - 60 * 60 * 1000; // within last hour

    return {
      recenttracks: {
        track: [{
          name: track?.name || "",
          artist: track?.artists?.[0]?.name ? { "#text": track.artists[0].name } : "",
          album: track?.album?.name || "",
          "@attr": { nowplaying: nowPlaying ? "true" : "false" }
        }]
      }
    };
  }

  window.WaggySpotify = { getStats, search, getArtist, getTrack, getRecentTracks };
})();
