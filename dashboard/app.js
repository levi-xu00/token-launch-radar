// Token Launch Radar dashboard: reads window.RADAR from data.js and renders the
// ranked pre-token board, the live-token view, and one protocol's valuation
// breakdown and farm plan. State lives in the URL hash so a view can be linked
// and screenshotted: #p=<slug> opens a protocol, #cat=, #q=, #tab=live preset
// the list. No fetch, no network.
(function () {
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows.slice();
  var wl = new Set(R.watchlist || []);
  var bySlug = new Map(rows.map(function (r) { return [r.slug, r]; }));

  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var mult = function (n) { return '× ' + n.toFixed(4); };
  var pct = function (n) {
    if (n === null || n === undefined) return '—';
    var s = (n > 0 ? '+' : '') + n.toFixed(1) + '%';
    return '<span class="' + (n >= 0 ? 'up' : 'down') + '">' + s + '</span>';
  };
  var chains = function (list) {
    if (!list || list.length === 0) return '—';
    var shown = list.slice(0, 2).join(', ');
    return esc(shown) + (list.length > 2 ? ' <span class="chains">+' + (list.length - 2) + '</span>' : '');
  };

  document.getElementById('meta').textContent =
    'Snapshot ' + R.as_of + ' · ' + R.source + ' · model ' + R.model_version +
    ' · snapshot-wide multiple ' + R.global_multiple.toFixed(4);
  document.getElementById('stats').innerHTML =
    '<div class="stat"><b>' + R.board_size + '</b><span>pre-token ranked</span></div>' +
    '<div class="stat"><b>' + R.watchlist_size + ' / ' + R.watchlist_size + '</b><span>watchlist covered</span></div>' +
    '<div class="stat"><b>' + R.early_size + '</b><span>early radar rows</span></div>' +
    '<div class="stat"><b>' + R.live_size + '</b><span>live tokens set aside</span></div>' +
    '<div class="stat"><b>' + money(R.floor_usd) + '</b><span>watchlist TVL floor</span></div>';

  var state = { tab: 'board', q: '', cat: '', sort: 'implied', p: null };
  function readHash() {
    var h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    if (h.get('tab') === 'live') state.tab = 'live';
    if (h.get('q')) state.q = h.get('q');
    if (h.get('cat')) state.cat = h.get('cat');
    if (h.get('sort')) state.sort = h.get('sort');
    if (h.get('p') && bySlug.has(h.get('p'))) state.p = h.get('p');
  }
  function writeHash() {
    var h = new URLSearchParams();
    if (state.tab === 'live') h.set('tab', 'live');
    if (state.q) h.set('q', state.q);
    if (state.cat) h.set('cat', state.cat);
    if (state.sort !== 'implied') h.set('sort', state.sort);
    if (state.p) h.set('p', state.p);
    var s = h.toString();
    history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
  }

  var catSel = document.getElementById('cat');
  var cats = Array.from(new Set(rows.map(function (r) { return r.category || '(none)'; }))).sort();
  cats.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c; catSel.appendChild(o);
  });

  var tbody = document.querySelector('#board tbody');
  var liveBody = document.querySelector('#livetable tbody');
  var detail = document.getElementById('detail');

  function openDetail(r) {
    state.p = r.slug;
    detail.hidden = false;
    document.getElementById('d-name').textContent = '#' + r.rank + ' ' + r.name;
    document.getElementById('d-sub').textContent =
      (r.category || 'Uncategorized') + ' · ' + (r.chains.join(', ') || 'no chains recorded') +
      ' · tracked since ' + (r.listed_at || 'unknown') +
      (r.age_days === null ? ' (age unknown, counted as 365 days)' : ' (' + r.age_days + ' days)') +
      (wl.has(r.slug) ? ' · on the snapshot watchlist' : ' · early radar row, below the watchlist floor');
    document.getElementById('d-tvl').textContent = money(r.tvl_usd);
    document.getElementById('d-mult').textContent = r.category_median !== null && r.category_median !== undefined
      ? mult(r.multiple) + ' — ' + (r.category || 'category') + ' median from ' + r.category_peers + ' tokenized peers'
      : mult(r.multiple) + ' — snapshot-wide median (fewer than 3 tokenized peers in its category)';
    document.getElementById('d-growth').textContent =
      mult(r.growth_multiplier) + ' — 7d TVL change ' + (r.change_7d === null ? 'not recorded, counted as 0%' : r.growth_pct.toFixed(1) + '% after clamping to −60%…+120%');
    document.getElementById('d-mat').textContent =
      mult(r.maturity_multiplier) + ' — 0.60 base rising to 1.00 over three tracked years';
    document.getElementById('d-implied').textContent = money(r.implied_value_usd);
    document.getElementById('d-farm').innerHTML =
      (r.farm_steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    document.getElementById('d-note').textContent =
      'The snapshot records no token for ' + r.name + ' (no CoinGecko id, no symbol, no market cap). ' +
      'That is what the snapshot says, not proof the protocol has no token anywhere.';
    Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function (tr) {
      tr.classList.toggle('sel', tr.getAttribute('data-slug') === r.slug);
    });
  }
  function closeDetail() {
    state.p = null;
    detail.hidden = true;
    Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function (tr) { tr.classList.remove('sel'); });
  }

  function renderBoard() {
    var list = rows.filter(function (r) {
      if (state.cat && (r.category || '(none)') !== state.cat) return false;
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q.toLowerCase()) === -1) return false;
      return true;
    });
    list.sort(function (a, b) {
      if (state.sort === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (state.sort === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      return b.implied_value_usd - a.implied_value_usd;
    });
    tbody.innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td><td>' + esc(r.name) +
        (wl.has(r.slug) ? '<span class="wl">watchlist</span>' : '') +
        '</td><td>' + esc(r.category || '—') + '</td><td>' + chains(r.chains) + '</td><td class="num">' +
        money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td><td class="num">' +
        r.multiple.toFixed(4) + '</td><td class="num">' + money(r.implied_value_usd) + '</td></tr>';
    }).join('');
    document.getElementById('count').textContent =
      'Showing ' + list.length + ' of ' + rows.length + ' protocols';
    if (state.p && bySlug.has(state.p)) openDetail(bySlug.get(state.p));
  }

  function renderLive() {
    liveBody.innerHTML = (R.live || []).map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td><td>' + chains(r.chains) +
        '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' +
        (r.mcap_usd === null ? '—' : money(r.mcap_usd)) + '</td><td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
    document.getElementById('count').textContent =
      'Showing ' + (R.live || []).length + ' already-trading tokens at market value — never ranked against the board';
  }

  function render() {
    var live = state.tab === 'live';
    document.getElementById('tab-board').classList.toggle('active', !live);
    document.getElementById('tab-live').classList.toggle('active', live);
    document.getElementById('board').hidden = live;
    document.getElementById('livetable').hidden = !live;
    document.getElementById('sort').disabled = live;
    catSel.disabled = live;
    if (live) { closeDetail(); renderLive(); } else { renderBoard(); }
    writeHash();
  }

  tbody.addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr');
    if (!tr) return;
    var r = bySlug.get(tr.getAttribute('data-slug'));
    if (r) { openDetail(r); writeHash(); detail.scrollIntoView({ block: 'nearest' }); }
  });
  document.getElementById('d-close').addEventListener('click', function () { closeDetail(); writeHash(); });
  document.getElementById('tab-board').addEventListener('click', function () { state.tab = 'board'; render(); });
  document.getElementById('tab-live').addEventListener('click', function () { state.tab = 'live'; render(); });
  document.getElementById('q').addEventListener('input', function (ev) { state.q = ev.target.value.trim(); renderBoard(); writeHash(); });
  catSel.addEventListener('change', function () { state.cat = catSel.value; renderBoard(); writeHash(); });
  document.getElementById('sort').addEventListener('change', function (ev) { state.sort = ev.target.value; renderBoard(); writeHash(); });

  readHash();
  document.getElementById('q').value = state.q;
  catSel.value = state.cat;
  document.getElementById('sort').value = state.sort;
  render();
})();
