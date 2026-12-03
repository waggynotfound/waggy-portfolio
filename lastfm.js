/* Public, read-only Last.fm data for the portfolio. Fetches via our own /api/lastfm-stats
   proxy so the API key never reaches the browser and CORS is not an issue. */
(() => {
  "use strict";

  const FM_USER = "waggynotfound";

  async function request(method, params = {}) {
    const query = new URLSearchParams({ method, user: FM_USER, format: "json", ...params });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch("/api/lastfm-stats?" + query, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error("Last.fm request failed");
      const data = await res.json();
      if (!data || typeof data !== "object" || "error" in data) throw new Error("Last.fm data unavailable");
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function count(value) {
    if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function year(registered) {
    const seconds = count(registered?.unixtime);
    if (!seconds || seconds * 1000 > Date.now()) return null;
    return new Date(seconds * 1000).getUTCFullYear();
  }

  const text = value => typeof value === "string" ? value.trim() : "";

  function chart(group, key, parse) {
    const total = count(group?.["@attr"]?.total);
    const rows = group?.[key];
    if (rows == null) return total === 0 ? [] : null;
    if (!Array.isArray(rows)) return null;
    if (!rows.length) return total > 0 ? null : [];
    const list = rows.slice(0, 5).map(parse);
    return list.every(Boolean) ? list : null;
  }

  async function getStats() {
    // Independent public endpoints: one unavailable chart mustn't erase the other.
    const [profile, artistData, trackData] = await Promise.all([
      request("user.getinfo").catch(() => null),
      request("user.gettopartists", { period: "overall", limit: "5" }).catch(() => null),
      request("user.gettoptracks", { period: "7day", limit: "5" }).catch(() => null)
    ]);
    const user = profile?.user;
    const artistChart = artistData?.topartists;
    const scrobbles = count(user?.playcount);
    const artists = count(user?.artist_count) ?? count(artistChart?.["@attr"]?.total);
    const since = year(user?.registered);
    const topArtists = chart(artistChart, "artist", row => {
      const name = text(row?.name), plays = count(row?.playcount);
      return name && plays !== null ? { name, plays } : null;
    });
    const topTracks = chart(trackData?.toptracks, "track", row => {
      const name = text(row?.name), artist = text(row?.artist?.name);
      return name && artist ? { name, artist } : null;
    });
    if ([scrobbles, artists, since, topArtists, topTracks].every(value => value === null)) {
      throw new Error("No Last.fm stats available");
    }
    return { updatedAt: new Date().toISOString(), scrobbles, artists, since, topArtists, topTracks };
  }

  window.WaggyLastFm = { getStats, getRecentTracks: () => request("user.getrecenttracks", { limit: "1" }) };
})();
