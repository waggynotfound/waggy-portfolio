/* Live profile panels. Public Last.fm reads go directly to Last.fm; Steam uses our server. */
(() => {
  'use strict';
  const interval = 5 * 60 * 1000;
  const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const formatDate = stamp => dateTime.format(new Date(stamp));
  const duration = minutes => minutes < 60 ? `${minutes}m` : `${numbers.format(minutes / 60)}h`;
  const empty = { topArtists: 'No artists scrobbled yet.', topTracks: 'No tracks scrobbled in the last 7 days.', mostPlayed: 'No playtime recorded.', recent: 'No games played in the last 2 weeks.' };
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  function drawChart(list, rows, unavailable) {
    const key = list.dataset.chart;
    if (!Array.isArray(rows) || !rows.length) {
      list.replaceChildren(make('li', 'feed-note', rows?.length === 0 ? empty[key] : unavailable));
      return;
    }
    const ranked = key === 'topArtists' || key === 'mostPlayed', games = key === 'mostPlayed';
    const value = row => games ? row.minutes : row.plays;
    const max = ranked ? Math.max(1, ...rows.map(value)) : 1;
    list.replaceChildren(...rows.slice(0, 5).map(row => {
      const li = make('li');
      li.append(make('span', ranked ? 'sp-name-a' : 'sp-t', row.name));
      if (ranked) {
        const bar = make('span', games ? 'sp-bar st-bar' : 'sp-bar');
        const fill = make('i');
        fill.style.setProperty('--w', (100 * value(row) / max) + '%');
        bar.setAttribute('aria-hidden', 'true');
        bar.append(fill);
        li.append(bar, make('span', 'sp-plays', games ? duration(row.minutes) : numbers.format(row.plays)));
      } else {
        li.append(make('span', 'sp-a', key === 'recent' ? duration(row.minutes) : row.artist));
      }
      return li;
    }));
  }

  async function getSteam() {
    if (location.protocol === 'file:') throw Error('static_preview');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch('/api/steam-stats', { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.headers.get('content-type')?.includes('application/json')) throw Error('unavailable');
      const data = await res.json();
      if (!res.ok) throw Error(data.error || 'unavailable');
      return data;
    } finally { clearTimeout(timer); }
  }

  function panel(id, name, load) {
    const root = document.getElementById(id);
    if (!root) return;
    const note = root.querySelector('[data-feed-status]');
    const fields = [...root.querySelectorAll('[data-stat]')];
    const charts = [...root.querySelectorAll('[data-chart]')];
    let checkedAt = 0, lastGood = null, busy = false;
    const update = async () => {
      if (busy || document.hidden || Date.now() - checkedAt < interval) return;
      busy = true;
      checkedAt = Date.now();
      if (!lastGood) note.textContent = `Checking ${name}…`;
      try {
        const data = await load();
        if (!Number.isFinite(Date.parse(data.updatedAt))) throw Error('unavailable');
        let partial = false;
        for (const el of fields) {
          const key = el.dataset.stat, n = data[key];
          el.textContent = Number.isFinite(n) ? (key === 'since' ? String(n) : numbers.format(n)) : '—';
          if (!Number.isFinite(n)) partial = true;
        }
        for (const list of charts) {
          const rows = data[list.dataset.chart];
          if (!Array.isArray(rows)) partial = true;
          drawChart(list, rows, 'This chart is unavailable.');
        }
        lastGood = data.updatedAt;
        note.textContent = `Updated ${formatDate(lastGood)}${partial ? ' · Some stats unavailable' : ''}`;
      } catch (error) {
        // Do not continue showing game data if Steam explicitly reports a private profile.
        if (error.message === 'private') lastGood = null;
        if (lastGood) {
          note.textContent = `Refresh unavailable · Last updated ${formatDate(lastGood)}`;
        } else {
          fields.forEach(el => { el.textContent = '—'; });
          charts.forEach(list => drawChart(list, null, 'No data available.'));
          const cause = { private: 'Game details are private.', not_configured: 'Steam stats are not connected yet.', static_preview: 'Steam stats need the hosted site.' };
          note.textContent = cause[error.message] || `${name} stats are temporarily unavailable.`;
        }
      } finally { busy = false; }
    };
    update();
    setInterval(update, interval);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', () => { checkedAt = 0; update(); });
  }
  panel('spotify', 'Last.fm', () => window.WaggyLastFm.getStats());
  panel('steam', 'Steam', getSteam);
})();
