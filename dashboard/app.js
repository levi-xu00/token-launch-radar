// Token Launch Radar dashboard (radar-3): reads window.RADAR from data.js and
// renders the evidence cover (758 reconciliation, holdout validation, top 10),
// the ranked pre-token board, the live-token view, and one protocol's model
// breakdown, costed verdict and farm plan. State lives in the URL hash so a
// view can be linked and screenshotted: #p=<slug> opens a protocol, #cat=,
// #q=, #tab=live preset the list. No fetch, no network.
(function () {
  var R = window.RADAR;
  if (!R) return;
  var rows = R.rows.slice();
  var wl = new Set(R.watchlist || []);
  var bySlug = new Map(rows.map(function (r) { return [r.slug, r]; }));
  var V = R.validation;

  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var money2 = function (n) { return (n < 0 ? '−$' : '$') + Math.abs(n).toFixed(2); };
  var pct1 = function (n) { return (n * 100).toFixed(1) + '%'; };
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
  var flagTag = function (r) {
    var tags = '';
    if (wl.has(r.slug)) tags += '<span class="wl">watchlist</span>';
    if (r.flag === 'parent_unverified') tags += '<span class="wl flag">parent unverified</span>';
    if (r.flag === 'name_derivative') tags += '<span class="wl flag">name derivative</span>';
    return tags;
  };
  var verdictTag = function (r) {
    return '<span class="verdict v-' + r.verdict.verdict.toLowerCase() + '">' + r.verdict.verdict + '</span>';
  };

  document.getElementById('meta').textContent =
    'Snapshot ' + R.as_of + ' · ' + R.source + ' · model ' + R.model_version +
    ' · expected value = curve value × 12-month launch odds';
  document.getElementById('stats').innerHTML =
    '<div class="stat"><b>' + R.board_size + '</b><span>pre-token ranked</span></div>' +
    '<div class="stat"><b>' + R.watchlist_size + ' / ' + R.watchlist_size + '</b><span>watchlist covered</span></div>' +
    '<div class="stat"><b>' + V.verdict_counts.FARM + ' / ' + V.verdict_counts.MARGINAL + ' / ' + V.verdict_counts.SKIP + '</b><span>farm / marginal / skip</span></div>' +
    '<div class="stat"><b>' + V.odds.auc.toFixed(3) + '</b><span>odds holdout AUC</span></div>' +
    '<div class="stat"><b>×/÷' + Math.exp(V.curve.median_abs_log_error).toFixed(2) + '</b><span>curve holdout median error</span></div>';

  // Evidence cover: the 758 reconciliation, counted by the pipeline.
  var rec = V.reconciliation;
  var tokenized = rec.tokenized_priced + rec.tokenized_zero_mcap + rec.tokenized_unpriced;
  var excluded = rec.excluded_category + rec.excluded_versioned_name + rec.excluded_wrapped_word + rec.excluded_exchange_prefix;
  document.getElementById('integrity').innerHTML =
    '<strong>' + rec.total + ' protocols = ' + tokenized + ' record a token</strong> (' +
    rec.tokenized_priced + ' priced + ' + rec.tokenized_zero_mcap + ' zero market cap + ' + rec.tokenized_unpriced + ' unpriced) + <strong>' +
    rec.board_rows + ' on this board</strong> (' + rec.board_house_watchlist + ' house watchlist + ' +
    rec.board_parent_suspect + ' parent-unverified + ' + rec.board_early + ' early + ' +
    rec.board_name_derivative + ' name-derivative) + <strong>' + excluded + ' excluded by rule</strong> (' +
    rec.excluded_category + ' category + ' + rec.excluded_versioned_name + ' versioned name + ' +
    rec.excluded_wrapped_word + ' wrapped/staked word + ' + rec.excluded_exchange_prefix + ' exchange prefix). ' +
    'Every protocol in exactly one class; the classes sum to the snapshot.';
  document.getElementById('validation').innerHTML =
    '<strong>Holdout validation</strong> (stratified 80/20, fixed seed, protocol fixed before the numbers): ' +
    'size curve log(mcap) = ' + V.curve.intercept.toFixed(4) + ' + ' + V.curve.slope.toFixed(4) + ' × log(TVL) over ' + V.curve.peers +
    ' priced peers; holdout median |log error| ' + V.curve.median_abs_log_error.toFixed(4) +
    ' (×/÷' + Math.exp(V.curve.median_abs_log_error).toFixed(2) + '), 80th percentile ×/÷' + Math.exp(V.curve.p80_abs_log_error).toFixed(2) +
    '; category offsets tested, ' + (V.curve.offsets_kept ? 'kept' : 'dropped (no holdout improvement)') + '. ' +
    'Odds model λ=' + V.odds.lambda + ' on ' + V.odds.positives + '/' + V.odds.total + ' recorded-token labels; holdout AUC ' +
    V.odds.auc.toFixed(4) + ', Brier ' + V.odds.brier.toFixed(4) + ' (null ' + V.odds.null_brier.toFixed(4) + '). ' +
    'Rank intervals: bootstrap B=' + V.bootstrap.replicates + ', seed ' + V.bootstrap.seed + '.';

  var a = V.verdict_assumptions;
  document.getElementById('verdict-how').innerHTML =
    '<strong>Costed farm verdict.</strong> Each row\'s plan is costed: capital tier by TVL, hold days by age, gas per transaction by first chain ' +
    '(Ethereum $8, Bitcoin/Tron $2, other chains $0.50), active minutes from the steps\' stated times. ' +
    'Scenario assumptions, stated because the snapshot carries no airdrop facts: an assumed pool of ' + pct1(a.drop_pct) +
    ' of the <em>curve value</em> (never the odds-weighted expected value, or the odds would count twice), competing farm capital of ' +
    pct1(a.farm_penetration) + ' of TVL, pro-rata share, expected return = pool × share × odds12. ' +
    'EV subtracts gas and the T-bill opportunity cost at ' + pct1(a.tbill_rate) + ' (' + esc(a.tbill_source) + ', ' + a.tbill_as_of + '); ' +
    '$/hr divides EV by active hours. FARM = EV &gt; 0 and $/hr ≥ $' + a.farm_usd_per_hr + '; MARGINAL = EV &gt; 0 below that; SKIP = EV ≤ 0. ' +
    'Sensitivity at ' + pct1(a.drop_pct_sensitivity[0]) + ' / ' + pct1(a.drop_pct_sensitivity[1]) + ' pool is in each row\'s detail. ' +
    'These are scenario numbers, not promises: no row is claimed to run a points program.';

  document.querySelector('#top10 tbody').innerHTML = rows.slice(0, 10).map(function (r) {
    return '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td><td>' + esc(r.name) + flagTag(r) +
      '</td><td class="num">' + money(r.value_usd) + '</td><td class="num">' + pct1(r.odds12) +
      '</td><td class="num">' + money(r.implied_value_usd) + '</td><td class="num">' + r.rank_lo + '–' + r.rank_hi +
      '</td><td>' + verdictTag(r) + '</td><td class="num">' + money2(r.verdict.usd_per_hr) + '</td></tr>';
  }).join('');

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
      (wl.has(r.slug) ? ' · on the snapshot watchlist' : r.flag === 'parent_unverified'
        ? ' · admitted with flag: parentProtocol unverifiable from the snapshot'
        : r.flag === 'name_derivative' ? ' · admitted with flag: name-evident derivative'
        : ' · early radar row, below the watchlist floor');
    document.getElementById('d-tvl').textContent = money(r.tvl_usd);
    document.getElementById('d-curve').textContent =
      money(r.value_usd) + ' — size curve over ' + V.curve.peers + ' priced peers (× ' + r.curve_multiple.toFixed(4) + ' of TVL)';
    document.getElementById('d-odds').textContent =
      pct1(r.odds12) + ' — cross-sectional age-gradient approximation, holdout AUC ' + V.odds.auc.toFixed(3);
    document.getElementById('d-interval').textContent =
      r.rank_lo + '–' + r.rank_hi + ' (10–90 percentile, B=' + V.bootstrap.replicates + ')';
    document.getElementById('d-implied').textContent = money(r.implied_value_usd);
    var v = r.verdict;
    document.getElementById('d-verdict').innerHTML =
      verdictTag(r) + ' EV ' + money2(v.ev_usd) + ' · ' + money2(v.usd_per_hr) + '/hr';
    document.getElementById('d-verdict-math').textContent =
      'pool ' + money(v.pool_usd) + ' (5% of curve value) × share ' + (v.share * 100).toFixed(4) + '% × odds ' + pct1(r.odds12) +
      ' = expected ' + money2(v.expected_usd) + '; minus gas ' + money2(v.gas_total_usd) +
      ' and T-bill hurdle on $' + v.capital_usd + ' for ' + v.hold_days + ' days; ' + v.minutes_total + ' active minutes. ' +
      'Sensitivity: EV ' + money2(v.ev_drop_2_5pct_usd) + ' at 2.5% pool, ' + money2(v.ev_drop_10pct_usd) + ' at 10%.';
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
    list.sort(function (x, y) {
      if (state.sort === 'tvl') return y.tvl_usd - x.tvl_usd;
      if (state.sort === 'growth') return (y.change_7d || 0) - (x.change_7d || 0);
      if (state.sort === 'odds') return y.odds12 - x.odds12;
      if (state.sort === 'evhr') return y.verdict.usd_per_hr - x.verdict.usd_per_hr;
      return y.implied_value_usd - x.implied_value_usd;
    });
    tbody.innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td><td>' + esc(r.name) + flagTag(r) +
        '</td><td>' + esc(r.category || '—') + '</td><td>' + chains(r.chains) + '</td><td class="num">' +
        money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td><td class="num">' +
        money(r.value_usd) + '</td><td class="num">' + pct1(r.odds12) + '</td><td class="num">' +
        money(r.implied_value_usd) + '</td><td class="num">' + r.rank_lo + '–' + r.rank_hi +
        '</td><td>' + verdictTag(r) + '</td><td class="num">' + money2(r.verdict.usd_per_hr) + '</td></tr>';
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

  function rowClick(ev) {
    var tr = ev.target.closest('tr');
    if (!tr) return;
    var r = bySlug.get(tr.getAttribute('data-slug'));
    if (r) { openDetail(r); writeHash(); detail.scrollIntoView({ block: 'nearest' }); }
  }
  tbody.addEventListener('click', rowClick);
  document.querySelector('#top10 tbody').addEventListener('click', rowClick);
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
