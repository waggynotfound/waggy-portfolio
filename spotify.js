/* Public Spotify data for the portfolio. Fetches via our own /api/spotify-stats
   proxy so client credentials never reach the browser and CORS is not an issue.

   NOTE: Personal listening data (your top artists, recently played, etc.)
   requires Spotify OAuth2 user authorization. This client uses Client Credentials
   for public endpoints (search, artist/track lookup). To add personal stats,
   extend the proxy to handle the Authorization Code flow.
*/
(() => {
  "use strict";

  async function request(endpoint, params = {}) {
    const query = new URLSearchParams(params);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch("/api/spotify-stats?" + query.toString() + (query.toString() ? "&" : "") + "endpoint=" + encodeURIComponent(endpoint), { signal: controller.signal, cache: "no-store" });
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
    // Public endpoints available via Client Credentials.
    // Personal stats (top artists, top tracks, recently played) need OAuth2 user auth.
    throw new Error("Spotify personal stats require OAuth2 user authorization");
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
    // Recently played requires Spotify OAuth2 user authorization (user-read-recently-played scope).
    // Client Credentials flow cannot access personal listening data.
    throw new Error("Spotify recently played requires OAuth2 user authorization");
  }

  window.WaggySpotify = { getStats, search, getArtist, getTrack, getRecentTracks };
})();
