(function () {
  'use strict';
  var B = window.RADAR;
  if (!B) { return; }

  var board = B.rows || [];
  var tradedRows = (B.traded || []).map(function (t) {
    return {
      slug: t.slug, name: t.name, category: t.category, chains: t.chains,
      tvl_usd: t.tvl_usd, change_7d: t.change_7d, age_days: t.age_days,
      lane: 'traded', odds: null, verdict: 'traded',
      implied_value_usd: t.mcap_usd, if_launches_usd: t.mcap_usd,
      p25_usd: null, p75_usd: null, deposit_usd: 0, net_usd: 0, net_per_hour: 0,
      farm_steps: null, mcap_usd: t.mcap_usd
    };
  });
  var ALL = board.concat(tradedRows);
  var model = B.model || {};

  var $ = function (id) { return document.getElementById(id); };
  var MONO = 'ui-monospace, Consolas, monospace';

  // ---- re-derived counts ----
  var count = function (arr, fn) { var c = 0, i; for (i = 0; i < arr.length; i++) if (fn(arr[i])) c++; return c; };
  var laneCount = {};
  laneCount['farmable'] = count(board, function (r) { return r.lane === 'farmable'; });
  laneCount['early'] = count(board, function (r) { return r.lane === 'early'; });
  laneCount['watching'] = count(board, function (r) { return r.lane === 'watching'; });
  laneCount['set-aside'] = count(board, function (r) { return r.lane === 'set-aside'; });
  laneCount['traded'] = tradedRows.length;

  var worthFarming = count(board, function (r) { return r.net_usd > 0 && r.net_per_hour > 20; });
  var termsKept = count(model.terms || [], function (t) { return t.kept; });
  var baseRate = board.length + tradedRows.length ? tradedRows.length / (board.length + tradedRows.length) : 0;
  var sumOdds = 0;
  for (var i = 0; i < board.length; i++) sumOdds += (board[i].odds || 0);
  var avgOdds = board.length ? sumOdds / board.length : 0;

  var fmt = function (n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    var neg = n < 0 ? '−' : '';
    if (a >= 1e12) return neg + '$' + (a / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return neg + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return neg + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return neg + '$' + (a / 1e3).toFixed(1) + 'K';
    return neg + '$' + n.toFixed(0);
  };
  var fnum = function (n, d) { if (n === null || n === undefined) return '—'; return n.toFixed(d === undefined ? 2 : d); };
  var pct = function (n) { return (n === null || n === undefined) ? '—' : n.toFixed(1) + '%'; };

  // ---- integrity strip ----
  var maxRank = 0;
  for (var ri = 0; ri < board.length; ri++) if (board[ri].rank > maxRank) maxRank = board[ri].rank;
  var neverRises = true;
  for (var k = 1; k < board.length; k++) {
    if (board[k].implied_value_usd > board[k - 1].implied_value_usd) { neverRises = false; break; }
  }
  var integrity = 'board = ' + board.length + ' rows · ranks 1..' + maxRank +
    ' · values ' + (neverRises ? 'never rise' : 'not monotone') +
    ' · watchlist ' + B.watch_covered + '/' + B.watchlist_size +
    ' · model fit on ' + model.n + ' traded protocols, R² ' + fnum(model.r2, 3);
  $('integrity').textContent = integrity;
  $('sub').textContent = board.length + ' pre-token protocols, ranked by expected launch value';

  // ---- KPI cards ----
  var kpis = [
    { v: '×' + fnum(model.missLoo) + ' / ×' + fnum(model.missWf), l: 'out-of-sample miss, LOO / walk-forward vs flat ×' + fnum(model.missBaselineLoo) },
    { v: termsKept + ' of ' + (model.terms || []).length, l: 'terms that survived both held-out tests' },
    { v: fnum(avgOdds) + ' vs ' + fnum(baseRate), l: 'average launch odds vs base rate, ' + board.length + ' protocols' },
    { v: worthFarming + ' of ' + board.length, l: 'worth farming, net > 0 and net/hour > 20' },
    { v: B.watch_covered + ' / ' + B.watchlist_size, l: 'watchlist protocols on the board' }
  ];
  var kh = '';
  for (var ki = 0; ki < kpis.length; ki++) {
    kh += '<div class="kpi"><b>' + kpis[ki].v + '</b><span>' + kpis[ki].l + '</span></div>';
  }
  $('kpis').innerHTML = kh;

  // ---- model evidence: three variants, side by side ----
  var variants = model.variants || [];
  var shipped = model.shipped || 'A';
  var vh = '<div class="vhead">value model: <b>variant ' + shipped + '</b> ships (' + (model.shippedName || '') +
    '), chosen by best held-out miss on ' + model.n + ' positive-mcap traded protocols.</div>';
  vh += '<div class="vrow">';
  for (var vi = 0; vi < variants.length; vi++) {
    var v = variants[vi];
    var on = v.label === shipped;
    vh += '<div class="vcell' + (on ? ' ship' : '') + '"><span class="vtag">' + v.label + '</span><b>' + v.name +
      '</b><em>miss &times;' + fnum(v.missLoo, 2) + ' / &times;' + fnum(v.missWf, 2) + ' (LOO/WF)</em>' +
      (on ? '<mark>ships</mark>' : '') + '</div>';
  }
  vh += '</div>';
  vh += '<div class="vfacts">growth slope ' + (model.growthSlope === undefined ? 0 : fnum(model.growthSlope, 3)) +
    ' on clamped change, age slope ' + (model.ageSlope === undefined ? 0 : fnum(model.ageSlope, 3)) + ' on ln age.</div>';

  // ---- term table ----
  var th = vh + '<table class="tt"><thead><tr><th>term</th><th>LOO delta</th><th>WF delta</th><th>kept</th></tr></thead><tbody>';
  var terms = model.terms || [];
  for (var ti = 0; ti < terms.length; ti++) {
    var t = terms[ti];
    var cls = t.kept ? 'keep' : 'drop';
    var label = t.name === 'category' ? 'category effect' : t.name;
    th += '<tr><td>' + label + '</td><td>' + (t.looDelta > 0 ? '+' : '') + fnum(t.looDelta, 3) +
      '</td><td>' + (t.wfDelta > 0 ? '+' : '') + fnum(t.wfDelta, 3) +
      '</td><td class="' + cls + '">' + (t.kept ? 'kept' : 'dropped') + '</td></tr>';
  }
  th += '</tbody></table>';
  $('terms').innerHTML = th;

  // ---- scatter ----
  var med = medianFeatures();
  var topCat = mostCommonCategory();
  var medianOdds = median(board.map(function (r) { return r.odds || 0; }));
  var p25Ratio = median(board.map(function (r) { return r.implied_value_usd ? (r.p25_usd || 0) / r.implied_value_usd : 0; }));
  var p75Ratio = median(board.map(function (r) { return r.implied_value_usd ? (r.p75_usd || 0) / r.implied_value_usd : 0; }));

  function fitCurve(tvl) {
    var f = model.features || ['x1'];
    var c = model.coef || [0];
    var ln = c[0];
    for (var i = 0; i < f.length; i++) {
      var name = f[i];
      var val = name === 'x1' ? Math.log(Math.max(tvl, 1)) : (med[name] || 0);
      ln += (c[i + 1] || 0) * val;
    }
    if (model.useCategory && model.categoryShift) ln += (model.categoryShift[topCat] || 0);
    return Math.exp(ln) * medianOdds;
  }

  var pts = ALL.filter(function (r) {
    return r.tvl_usd > 0 && (r.lane === 'traded' ? (r.mcap_usd > 0) : r.implied_value_usd > 0);
  });
  var xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  pts.forEach(function (r) {
    var x = Math.log(r.tvl_usd);
    var y = Math.log(r.lane === 'traded' ? r.mcap_usd : r.implied_value_usd);
    if (x < xMin) xMin = x; if (x > xMax) xMax = x;
    if (y < yMin) yMin = y; if (y > yMax) yMax = y;
  });
  var pad = 6;
  xMin -= pad; xMax += pad; yMin -= pad; yMax += pad;
  var W = 760, H = 340, m = { l: 44, r: 12, t: 12, b: 26 };
  function SX(x) { return m.l + (x - xMin) / (xMax - xMin) * (W - m.l - m.r); }
  function SY(y) { return H - m.b - (y - yMin) / (yMax - yMin) * (H - m.t - m.b); }
  var colLane = { 'farmable': '#1B6B4C', 'early': '#B5851A', 'watching': '#9AA0A6', 'set-aside': '#7A5FA0', 'traded': '#17677A' };

  var svg = '';
  svg += '<line x1="' + SX(xMin) + '" y1="' + SY(yMin) + '" x2="' + SX(xMax) + '" y2="' + SY(yMin) + '" stroke="#C9C5BC"/>';
  svg += '<line x1="' + SX(xMin) + '" y1="' + SY(yMin) + '" x2="' + SX(xMin) + '" y2="' + SY(yMax) + '" stroke="#C9C5BC"/>';

  // P25-P75 ribbon and fitted curve
  var curvePts = [];
  var steps = 30;
  var bandLo = [], bandHi = [];
  for (var s = 0; s <= steps; s++) {
    var tv = Math.exp(xMin + (xMax - xMin) * s / steps);
    var yc = Math.log(fitCurve(tv));
    curvePts.push([SX(Math.log(tv)), SY(yc)]);
    bandLo.push([SX(Math.log(tv)), SY(Math.log(fitCurve(tv) * p25Ratio))]);
    bandHi.push([SX(Math.log(tv)), SY(Math.log(fitCurve(tv) * p75Ratio))]);
  }
  var ribbon = bandLo.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + ' ' +
    bandHi.slice().reverse().map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
  svg += '<polygon points="' + ribbon + '" fill="#1B6B4C" opacity="0.10"/>';
  svg += '<polyline points="' + curvePts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '" fill="none" stroke="#1B6B4C" stroke-width="2"/>';
  var last = curvePts[curvePts.length - 1];
  svg += '<text x="' + (last[0] - 8) + '" y="' + (last[1] - 8) + '" font-family="' + MONO + '" font-size="10" fill="#1B6B4C" text-anchor="end">fitCurve()</text>';

  // dots
  var frag = '';
  pts.forEach(function (r) {
    var x = Math.log(r.tvl_usd), y = Math.log(r.lane === 'traded' ? r.mcap_usd : r.implied_value_usd);
    frag += '<circle cx="' + SX(x) + '" cy="' + SY(y) + '" r="2.6" fill="' + (colLane[r.lane] || '#9AA0A6') + '" opacity="0.7"/>';
  });
  svg += frag;
  $('scatter').innerHTML = svg;
  $('scatterNote').textContent = 'one dot per protocol, x = ln TVL, y = ln implied value (or market cap for traded), the line is the fitted value curve and the ribbon is its P25-P75 band';

  // ---- lane chips ----
  var laneLabels = [['all', board.length, true], ['farmable', laneCount['farmable']], ['early', laneCount['early']], ['watching', laneCount['watching']], ['set-aside', laneCount['set-aside']], ['traded', laneCount['traded']]];
  var chips = '';
  for (var li = 0; li < laneLabels.length; li++) {
    var ll = laneLabels[li];
    chips += '<button class="chip' + (ll[2] ? ' on' : '') + '" data-lane="' + ll[0] + '">' + ll[0] + ' <b>' + ll[1] + '</b></button>';
  }
  $('lanes').innerHTML = chips;
  var chipsEls = $('lanes').querySelectorAll('.chip');
  for (var ci = 0; ci < chipsEls.length; ci++) {
    chipsEls[ci].addEventListener('click', function () {
      var lane = this.getAttribute('data-lane');
      state.lane = lane;
      state.laneSet = (lane !== 'all');
      refreshChips();
      buildCatFilter();
      render();
    });
  }

  // ---- filters ----
  var state = { lane: 'all', laneSet: false, cat: 'all', tvl: 'all', minOdds: 0, q: '', sort: { key: 'rank', dir: 1 } };
  function buildCatFilter() {
    var sel = $('fCat');
    var seen = {};
    var rows = visiblePool();
    rows.forEach(function (r) { seen[r.category] = 1; });
    var cats = Object.keys(seen).sort();
    var html = '<option value="all">all categories</option>';
    for (var c = 0; c < cats.length; c++) html += '<option value="' + cats[c] + '">' + cats[c] + '</option>';
    var cur = sel.value;
    sel.innerHTML = html;
    if (cur && seen[cur]) sel.value = cur;
  }
  function visiblePool() {
    if (state.laneSet && state.lane === 'traded') return tradedRows;
    if (state.laneSet) return board.filter(function (r) { return r.lane === state.lane; });
    return board;
  }
  function refreshChips() {
    var els = $('lanes').querySelectorAll('.chip');
    for (var i = 0; i < els.length; i++) {
      els[i].className = 'chip';
      if (els[i].getAttribute('data-lane') === state.lane) els[i].className = 'chip on';
    }
  }

  // ---- table ----
  var cols = [
    { key: 'rank', label: '#', num: true, s: true },
    { key: 'name', label: 'protocol', s: true, l: true },
    { key: 'lane', label: 'lane', s: true },
    { key: 'tvl_usd', label: 'TVL', num: true },
    { key: 'change_7d', label: '7D', num: true },
    { key: 'odds', label: 'launch odds', num: true },
    { key: 'if_launches_usd', label: 'if it launches', num: true },
    { key: 'implied_value_usd', label: 'implied', num: true },
    { key: 'deposit_usd', label: 'deposit', num: true },
    { key: 'net_usd', label: 'net', num: true },
    { key: 'net_per_hour', label: '$/hour', num: true },
    { key: 'verdict', label: 'verdict', s: true }
  ];
  function headerHTML() {
    var h = '<tr>';
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      var arrow = state.sort.key === c.key ? (state.sort.dir === 1 ? ' ↑' : ' ↓') : '';
      h += '<th class="' + (c.s ? 's' : '') + '" data-key="' + c.key + '">' + c.label + arrow + '</th>';
    }
    h += '</tr>';
    return h;
  }
  function onHead() {
    var k = this.getAttribute('data-key');
    if (state.sort.key === k) state.sort.dir = -state.sort.dir;
    else state.sort = { key: k, dir: k === 'rank' ? 1 : -1 };
    bindTheads();
    render();
  }
  function bindTheads() {
    $('board').querySelector('thead').innerHTML = headerHTML();
    var hs = $('board').querySelectorAll('thead th');
    for (var i = 0; i < hs.length; i++) hs[i].addEventListener('click', onHead);
  }
  bindTheads();

  function cellHTML(r) {
    var chain = (r.chains && r.chains[0]) || '';
    var lane = r.lane;
    var tds = '<td class="rank">' + (r.rank || '·') + '</td>';
    tds += '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.category) + (chain ? ' · ' + esc(chain) : '') + '</span></td>';
    tds += '<td class="l"><span class="dot" style="background:' + colLane[lane] + '"></span><span class="lane-' + lane + '">' + lane + '</span></td>';
    tds += '<td class="num">' + fmt(r.tvl_usd) + '</td>';
    tds += '<td class="num">' + pct(r.change_7d) + '</td>';
    tds += '<td class="num">' + (r.odds === null || r.odds === undefined ? '—' : fnum(r.odds)) + '</td>';
    tds += '<td class="num">' + fmt(r.if_launches_usd) + '</td>';
    tds += '<td class="num"><b>' + fmt(r.implied_value_usd) + '</b></td>';
    tds += '<td class="num">$' + r.deposit_usd + '</td>';
    tds += '<td class="num">' + fmt(r.net_usd) + '</td>';
    tds += '<td class="num">' + (r.net_per_hour === 0 && r.lane === 'traded' ? '—' : fnum(r.net_per_hour, 1)) + '</td>';
    tds += '<td class="v-' + (r.verdict || '') + '">' + (r.verdict || '') + '</td>';
    return tds;
  }
  function filterRows() {
    var rows = visiblePool().slice();
    if (state.cat !== 'all') rows = rows.filter(function (r) { return r.category === state.cat; });
    if (state.tvl !== 'all') rows = rows.filter(function (r) { return tvlTier(r.tvl_usd) === state.tvl; });
    if (state.minOdds > 0) rows = rows.filter(function (r) { return r.odds !== null && r.odds >= state.minOdds; });
    if (state.q) {
      var q = state.q.toLowerCase();
      rows = rows.filter(function (r) { return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0; });
    }
    var key = state.sort.key;
    rows.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (va === null || va === undefined) va = -Infinity;
      if (vb === null || vb === undefined) vb = -Infinity;
      var cmp = (typeof va === 'string' ? (va < vb ? -1 : va > vb ? 1 : 0) : va - vb);
      return cmp * state.sort.dir;
    });
    return rows;
  }
  function render() {
    var rows = filterRows();
    var body = '';
    for (var i = 0; i < rows.length; i++) {
      body += '<tr data-slug="' + rows[i].slug + '">' + cellHTML(rows[i]) + '</tr>';
    }
    var tb = $('board').querySelector('tbody');
    tb.innerHTML = body;
    var trs = tb.querySelectorAll('tr');
    for (var t = 0; t < trs.length; t++) {
      trs[t].addEventListener('click', function () {
        openDetail(this.getAttribute('data-slug'));
      });
    }
    $('oddsVal').textContent = (state.minOdds * 100).toFixed(0) + '%';
  }

  // ---- detail drawer ----
  function findRow(slug) {
    for (var i = 0; i < ALL.length; i++) if (ALL[i].slug === slug) return ALL[i];
    return null;
  }
  function openDetail(slug) {
    var r = findRow(slug);
    if (!r) return;
    var html = '<h3>' + esc(r.name) + '</h3>';
    html += '<p class="meta">' + esc(r.slug) + ' · ' + esc(r.category) + ' · rank ' + (r.rank || 'traded') + ' · lane ' + esc(r.lane) + '</p>';
    if (r.lane === 'traded') {
      html += '<p>This token already trades. Market cap ' + fmt(r.mcap_usd) + ', TVL ' + fmt(r.tvl_usd) + ', 7-day change ' + pct(r.change_7d) + '. No farm plan.</p>';
    } else {
      html += '<h4>Three-part plan</h4><ol class="plan">';
      var steps = r.farm_steps || [];
      for (var i = 0; i < steps.length; i++) html += '<li>' + esc(steps[i]) + '</li>';
      html += '</ol>';
      html += '<h4>Why this value</h4>';
      html += '<div class="bucket">launch odds ' + fnum(r.odds) + ' · if it launches ' + fmt(r.if_launches_usd) +
        ' · implied ' + fmt(r.implied_value_usd) + ' · P25 ' + fmt(r.p25_usd) + ' · P75 ' + fmt(r.p75_usd) + '</div>';
      html += '<div class="modelgrid">';
      html += '<div><b>' + fmt(r.tvl_usd) + '</b>TVL</div>';
      html += '<div><b>' + pct(r.change_7d) + '</b>7-day change</div>';
      html += '<div><b>' + (r.age_days === null ? '—' : r.age_days + ' days') + '</b>no-token age</div>';
      html += '<div><b>' + (r.chains || []).length + '</b>chains</div>';
      html += '<div><b>$' + r.deposit_usd + '</b>deposit</div>';
      html += '<div><b>' + fmt(r.net_usd) + '</b>net at 2% share</div>';
      html += '</div>';
    }
    $('detail').innerHTML = html;
    $('drawer').hidden = false;
  }
  $('close').addEventListener('click', function () { $('drawer').hidden = true; });
  $('drawer').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });

  // ---- filter events ----
  $('fLane').addEventListener('change', function () { state.lane = this.value; state.laneSet = this.value !== 'all'; refreshChips(); render(); });
  $('fCat').addEventListener('change', function () { state.cat = this.value; render(); });
  $('fTvl').addEventListener('change', function () { state.tvl = this.value; render(); });
  $('fOdds').addEventListener('input', function () { state.minOdds = parseInt(this.value, 10) / 100; render(); });
  $('fSearch').addEventListener('input', function () { state.q = this.value; render(); });
  $('fTvl').innerHTML = '<option value="all">all tvl</option><option value="<100M">&lt;100M</option><option value="100M-1B">100M–1B</option><option value="1B-5B">1B–5B</option><option value=">5B">&gt;5B</option>';
  $('fLane').innerHTML = '<option value="all">all lanes</option><option value="farmable">farmable</option><option value="early">early</option><option value="watching">watching</option><option value="set-aside">set-aside</option><option value="traded">traded</option>';

  // ---- helpers ----
  function tvlTier(t) { if (t < 1e8) return '<100M'; if (t < 1e9) return '100M-1B'; if (t < 5e9) return '1B-5B'; return '>5B'; }
  function medianFeatures() {
    var ages = board.map(function (r) { return r.age_days || 365; });
    var ch = board.map(function (r) { return (r.chains || []).length; });
    var c7 = board.map(function (r) { return r.change_7d || 0; });
    return {
      x3: Math.log(Math.max(median(ages), 30)),
      x4: Math.log(Math.max(median(ch), 1)),
      x2: Math.max(-0.4, Math.min(0.8, median(c7) / 100)),
      x5: median(ages) < 180 ? 1 : 0
    };
  }
  function mostCommonCategory() {
    var c = {}, best = '', bc = 0, i;
    for (i = 0; i < board.length; i++) {
      var k = board[i].category;
      c[k] = (c[k] || 0) + 1;
      if (c[k] > bc) { bc = c[k]; best = k; }
    }
    return best;
  }
  function median(arr) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var n = s.length;
    if (n % 2 === 1) return s[(n - 1) / 2];
    return (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m];
    });
  }

  // ---- initial state from URL ----
  var params = new URLSearchParams(location.search);
  var sSlug = params.get('slug');
  var sLane = params.get('lane');
  var sMinOdds = parseFloat(params.get('minOdds'));
  if (sLane && ['farmable', 'early', 'watching', 'set-aside', 'traded'].indexOf(sLane) >= 0) {
    state.lane = sLane; state.laneSet = true;
  }
  if (!isNaN(sMinOdds) && sMinOdds >= 0 && sMinOdds <= 1) state.minOdds = sMinOdds;

  buildCatFilter();
  refreshChips();
  render();
  if (sSlug) openDetail(sSlug);
})();
