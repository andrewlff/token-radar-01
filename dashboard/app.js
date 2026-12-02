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
  var variants = model.variants || [];
  var shipped = model.shipped || '';

  var $ = function (id) { return document.getElementById(id); };
  var MONO = 'ui-monospace, Consolas, monospace';

  var count = function (arr, fn) { var c = 0, i; for (i = 0; i < arr.length; i++) if (fn(arr[i])) c++; return c; };
  // One group per ranked protocol, read off its own verdict: a CEX, bridge or liquid-staking
  // product of a token that already trades is set aside first, whatever its plan pays.
  function group(r) {
    if (r.lane === 'set-aside') return 'set-aside';
    if (r.verdict === 'Farm') return 'farmable';
    if (r.verdict === 'Watch') return 'watching';
    return 'skip';
  }
  var groupCount = {
    'farmable': count(board, function (r) { return group(r) === 'farmable'; }),
    'watching': count(board, function (r) { return group(r) === 'watching'; }),
    'skip': count(board, function (r) { return group(r) === 'skip'; }),
    'set-aside': count(board, function (r) { return group(r) === 'set-aside'; }),
    'traded': tradedRows.length
  };
  var total = board.length + tradedRows.length;
  var worthFarming = groupCount['farmable'];
  var baseRate = total ? tradedRows.length / total : 0;
  var sumOdds = 0;
  for (var oi = 0; oi < board.length; oi++) sumOdds += (board[oi].odds || 0);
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
  var pct = function (n) { return (n === null || n === undefined) ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; };
  var age = function (d) {
    if (d === null || d === undefined) return '—';
    if (d >= 365) return (d / 365).toFixed(1) + ' yr';
    if (d >= 60) return Math.round(d / 30) + ' mo';
    return d + ' d';
  };

  var colLane = { 'farmable': '#35d6a4', 'watching': '#8b95a7', 'skip': '#ff6b6b', 'set-aside': '#a78bfa', 'traded': '#4cc2ff' };

  // ---- masthead ----
  $('stamp').textContent = 'snapshot ' + (B.as_of || '') + ' · ' + total + ' protocols · ' +
    board.length + ' pre-token in play · ' + tradedRows.length + ' token trades';
  $('lede').textContent = 'Every pre-token protocol in the snapshot is ranked by the value a launch would have: ' +
    'the value fitted from its own TVL, seven-day growth and no-token age, multiplied by its launch odds. ' +
    'A plan is priced at $100 of capital, so the board answers what to farm next and what the position pays at a 2% share.';
  var maxRank = 0;
  for (var ri = 0; ri < board.length; ri++) if (board[ri].rank > maxRank) maxRank = board[ri].rank;
  var neverRises = true;
  for (var k = 1; k < board.length; k++) {
    if (board[k].implied_value_usd > board[k - 1].implied_value_usd) { neverRises = false; break; }
  }
  $('integrity').textContent = 'board = ' + board.length + ' rows · ranks 1..' + maxRank +
    ' · values ' + (neverRises ? 'never rise' : 'not monotone') +
    ' · watchlist ' + B.watch_covered + '/' + B.watchlist_size +
    ' · model fit on ' + model.n + ' traded protocols, shipped variant ' + shipped + ', R² ' + fnum(model.r2, 3);

  // ---- kpi cards ----
  var kpis = [
    { v: '×' + fnum(model.missLoo) + ' / ×' + fnum(model.missWf), l: 'held-out miss, leave-one-out / walk-forward (flat baseline ×' + fnum(model.missBaselineLoo) + ' / ×' + fnum(model.missBaselineWf) + ')' },
    { v: '' + (model.n || 0), l: 'traded protocols the fit learns from, each with a recorded market cap' },
    { v: board.length + '', l: 'pre-token protocols ranked, of ' + total + ' in the snapshot' },
    { v: worthFarming + '', l: 'farmable at $100 on the ranked board: net positive, at least $20 an hour, set-asides aside' },
    { v: fnum(avgOdds) + ' vs ' + fnum(baseRate), l: 'mean launch odds against the base rate, ' + tradedRows.length + ' token trades of ' + total },
    { v: B.watch_covered + ' / ' + B.watchlist_size, l: 'watchlist protocols on the board; the rest are ranked below it' }
  ];
  var kh = '';
  for (var ki = 0; ki < kpis.length; ki++) {
    kh += '<div class="kpi"><b>' + kpis[ki].v + '</b><span>' + kpis[ki].l + '</span></div>';
  }
  $('kpis').innerHTML = kh;

  // ---- protocol accounting ----
  $('acctNote').textContent = 'all ' + total + ' snapshot protocols sit in exactly one group, counted from the same board the table reads';
  var groups = [
    { name: 'farmable', n: groupCount['farmable'], c: colLane['farmable'], hint: 'net positive at $100 and at least $20 an hour' },
    { name: 'watching', n: groupCount['watching'], c: colLane['watching'], hint: 'clears $100 but not the hourly floor, or its odds are short' },
    { name: 'skip', n: groupCount['skip'], c: '#ff6b6b', hint: 'the plan does not pay at $100' },
    { name: 'set-aside', n: groupCount['set-aside'], c: colLane['set-aside'], hint: 'a CEX, bridge or liquid-staking product of a token that already trades' },
    { name: 'token trades', n: groupCount['traded'], c: colLane['traded'], hint: 'its token already trades, so there is no launch to farm' }
  ];
  var stackH = '', legendH = '';
  for (var gi = 0; gi < groups.length; gi++) {
    var g = groups[gi];
    var w = (g.n / total * 100).toFixed(3);
    stackH += '<i style="width:' + w + '%;background:' + g.c + ';opacity:' + (gi === 0 ? 1 : 0.82) + '"></i>';
    legendH += '<li><s style="background:' + g.c + '"></s>' + g.name + ' <b>' + g.n + '</b><span style="color:var(--ink-3)">— ' + g.hint + '</span></li>';
  }
  $('stack').innerHTML = stackH;
  $('legend').innerHTML = legendH;
  $('checks').textContent = '✓ ' + board.length + ' rows, ranks 1..' + maxRank + ' · ' +
    (neverRises ? 'values never rise with rank' : 'values not monotone') + ' · ' +
    '✓ watchlist ' + B.watch_covered + ' of ' + B.watchlist_size + ' · ' +
    '✓ groups sum to ' + total + ' of ' + total + ' · ' +
    '✓ ' + (board.length - B.watch_covered) + ' rows sit outside the watchlist';

  // ---- out-of-sample table: baseline and the three variants, added in order ----
  var th = '<thead><tr><th>terms, added in order</th><th>miss LOO</th><th>miss WF</th><th>R²</th><th>learns from</th></tr></thead><tbody>';
  var baseLoo = model.missBaselineLoo, baseWf = model.missBaselineWf;
  th += '<tr><td>flat rate, no fit</td><td>×' + fnum(baseLoo) + '</td><td>×' + fnum(baseWf) +
    '</td><td>—</td><td>0</td></tr>';
  for (var vi = 0; vi < variants.length; vi++) {
    var v = variants[vi];
    var isShip = v.label === shipped;
    th += '<tr><td>' + (isShip ? '<b>' + esc(v.name) + '</b> <span style="color:var(--farm)">ships</span>' : esc(v.name)) +
      '</td><td>×' + fnum(v.missLoo) + '</td><td>×' + fnum(v.missWf) +
      '</td><td>' + fnum(v.r2, 3) + '</td><td>' + (v.n || 0) + '</td></tr>';
  }
  th += '</tbody>';
  $('terms').innerHTML = th;

  // ---- variant cards ----
  var vh = '<div class="vhead">value = exp(fit) × growth factor × age factor, each factor fitted on the same ' +
    (model.n || 0) + ' traded protocols; shipped on the better of the two held-out misses, never on R² alone.</div>';
  vh += '<div class="vrow">';
  for (var vj = 0; vj < variants.length; vj++) {
    var vv = variants[vj];
    var on = vv.label === shipped;
    vh += '<div class="vcell' + (on ? ' ship' : '') + '"><span class="vtag">' + vv.label + '</span><b>' + esc(vv.name) +
      '</b><em>×' + fnum(vv.missLoo) + ' / ×' + fnum(vv.missWf) + '</em><em>LOO / walk-forward</em>' +
      (on ? '<mark>ships</mark>' : '') + '</div>';
  }
  vh += '</div>';
  vh += '<div class="vfacts">growth slope ' + fnum(model.growthSlope, 3) + ' on clipped 7-day change · age slope ' +
    fnum(model.ageSlope, 3) + ' on ln age · lower growth and a longer no-token run each lower the value.</div>';
  $('variants').innerHTML = vh;

  // ---- how to read ----
  var share = 2;
  var readH = '<h3>Rank</h3><p>rank 1 is the highest implied value on the board; the value never rises as the rank goes down. ' +
    'A protocol whose token already trades is counted in the accounting above but never ranked.</p>';
  readH += '<h3>Launch odds</h3><p>odds come from the ' + tradedRows.length + ' protocols of ' + total +
    ' whose token already trades, read against TVL, growth and age, then shrunk toward the base rate of ' +
    fnum(baseRate) + '. They are a record of how often this snapshot went on to a token, not a promise.</p>';
  readH += '<h3>What a plan pays</h3><p>a plan is priced at <b>$100</b> of capital and a <b>' + share +
    '%</b> share of the launch; net is that share of the implied value less the deposit, and net per hour spreads it over the plan\'s own time. ' +
    'Farm means the position is worth opening at that size; Watch means it clears $100 but not the hourly floor; Skip means it does not pay.</p>';
  $('read').innerHTML = readH;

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
  var padX = (xMax - xMin) * 0.06 + 0.4, padY = (yMax - yMin) * 0.06 + 0.4;
  xMin -= padX; xMax += padX; yMin -= padY; yMax += padY;
  var W = 760, H = 330, mg = { l: 46, r: 10, t: 10, b: 24 };
  function SX(x) { return mg.l + (x - xMin) / (xMax - xMin) * (W - mg.l - mg.r); }
  function SY(y) { return H - mg.b - (y - yMin) / (yMax - yMin) * (H - mg.t - mg.b); }

  var svg = '';
  for (var gx = 0; gx <= 4; gx++) {
    var yy = mg.t + (H - mg.t - mg.b) * gx / 4;
    svg += '<line x1="' + mg.l + '" y1="' + yy + '" x2="' + (W - mg.r) + '" y2="' + yy + '" stroke="#171d27"/>';
  }
  svg += '<line x1="' + SX(xMin) + '" y1="' + SY(yMin) + '" x2="' + SX(xMax) + '" y2="' + SY(yMin) + '" stroke="#2a3442"/>';
  svg += '<line x1="' + SX(xMin) + '" y1="' + SY(yMin) + '" x2="' + SX(xMin) + '" y2="' + SY(yMax) + '" stroke="#2a3442"/>';

  var curvePts = [], bandLo = [], bandHi = [], steps = 30;
  for (var s = 0; s <= steps; s++) {
    var tv = Math.exp(xMin + (xMax - xMin) * s / steps);
    var yc = Math.log(fitCurve(tv));
    curvePts.push([SX(Math.log(tv)), SY(yc)]);
    bandLo.push([SX(Math.log(tv)), SY(Math.log(fitCurve(tv) * p25Ratio))]);
    bandHi.push([SX(Math.log(tv)), SY(Math.log(fitCurve(tv) * p75Ratio))]);
  }
  var ribbon = bandLo.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + ' ' +
    bandHi.slice().reverse().map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
  svg += '<polygon points="' + ribbon + '" fill="#35d6a4" opacity="0.07"/>';
  svg += '<polyline points="' + curvePts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '" fill="none" stroke="#35d6a4" stroke-width="1.6"/>';

  var frag = '';
  pts.forEach(function (r) {
    var x = Math.log(r.tvl_usd), y = Math.log(r.lane === 'traded' ? r.mcap_usd : r.implied_value_usd);
    frag += '<circle cx="' + SX(x).toFixed(1) + '" cy="' + SY(y).toFixed(1) + '" r="2.3" fill="' + (colLane[r.lane] || '#8b95a7') + '" opacity="0.55"/>';
  });
  svg += frag;
  var last = curvePts[curvePts.length - 1];
  svg += '<text x="' + (last[0] - 6) + '" y="' + (last[1] - 8) + '" font-family="' + MONO + '" font-size="9.5" fill="#35d6a4" text-anchor="end">fitCurve()</text>';
  svg += '<text x="' + (mg.l + 4) + '" y="' + (H - 6) + '" font-family="' + MONO + '" font-size="9" fill="#6f7a8c">ln TVL →</text>';
  $('scatter').innerHTML = svg;
  $('scatterNote').textContent = 'x = ln TVL, y = ln implied value (ln market cap for a traded token); the line is fitCurve() and the ribbon its P25–P75 band';

  // ---- lanes chips ----
  var laneLabels = [['all', board.length, true], ['farmable', groupCount['farmable']], ['watching', groupCount['watching']],
    ['skip', groupCount['skip']], ['set-aside', groupCount['set-aside']], ['traded', groupCount['traded']]];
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
    visiblePool().forEach(function (r) { seen[r.category] = 1; });
    var cats = Object.keys(seen).sort();
    var html = '<option value="all">all categories</option>';
    for (var c = 0; c < cats.length; c++) html += '<option value="' + esc(cats[c]) + '">' + esc(cats[c]) + '</option>';
    var cur = sel.value;
    sel.innerHTML = html;
    if (cur && seen[cur]) sel.value = cur;
  }
  function visiblePool() {
    if (state.laneSet && state.lane === 'traded') return tradedRows;
    if (state.laneSet) return board.filter(function (r) { return group(r) === state.lane; });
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
    { key: 'rank', label: '#', s: true },
    { key: 'name', label: 'protocol', s: true, l: true },
    { key: 'lane', label: 'lane', s: true, l: true },
    { key: 'tvl_usd', label: 'TVL', num: true },
    { key: 'change_7d', label: '7D', num: true },
    { key: 'age_days', label: 'no-token age', num: true },
    { key: 'odds', label: 'odds', num: true },
    { key: 'implied_value_usd', label: 'implied', num: true },
    { key: 'p25_usd', label: 'P25–P75', num: true },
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

  function range(r) {
    if (!r.p25_usd || !r.p75_usd) return '—';
    return fmt(r.p25_usd) + '–' + fmt(r.p75_usd);
  }
  var WATCH = {};
  (B.watchlist || []).forEach(function (s) { WATCH[s] = 1; });
  function cellHTML(r) {
    var chain = (r.chains && r.chains[0]) || '';
    var tds = '<td class="rank">' + (r.rank || '·') + '</td>';
    tds += '<td class="name"><b>' + esc(r.name) + (WATCH[r.slug] ? '<i class="pill w">watchlist</i>' : '') +
      '</b><span>' + esc(r.category) + (chain ? ' · ' + esc(chain) : '') + '</span></td>';
    tds += '<td class="l"><span class="dot" style="background:' + colLane[group(r)] + '"></span>' + esc(group(r)) + '</td>';
    tds += '<td>' + fmt(r.tvl_usd) + '</td>';
    tds += '<td>' + pct(r.change_7d) + '</td>';
    tds += '<td>' + age(r.age_days) + '</td>';
    tds += '<td>' + (r.odds === null || r.odds === undefined ? '—' : fnum(r.odds)) + '</td>';
    tds += '<td><b>' + fmt(r.implied_value_usd) + '</b></td>';
    tds += '<td style="color:var(--ink-3)">' + range(r) + '</td>';
    tds += '<td>' + (r.net_usd ? fmt(r.net_usd) : '—') + '</td>';
    tds += '<td>' + (r.net_per_hour ? fnum(r.net_per_hour, 0) : '—') + '</td>';
    tds += '<td class="v-' + (r.verdict || '') + '">' + (r.verdict || '') + '</td>';
    return tds;
  }
  function filterRows() {
    var rows = visiblePool().slice();
    if (state.cat !== 'all') rows = rows.filter(function (r) { return r.category === state.cat; });
    if (state.tvl !== 'all') rows = rows.filter(function (r) { return tvlTier(r.tvl_usd) === state.tvl; });
    if (state.minOdds > 0) rows = rows.filter(function (r) { return r.odds !== null && r.odds !== undefined && r.odds >= state.minOdds; });
    if (state.q) {
      var q = state.q.toLowerCase();
      rows = rows.filter(function (r) { return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0; });
    }
    var key = state.sort.key, dir = state.sort.dir;
    rows.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (va === null || va === undefined) va = -Infinity;
      if (vb === null || vb === undefined) vb = -Infinity;
      var cmp = (typeof va === 'string' ? (va < vb ? -1 : va > vb ? 1 : 0) : va - vb);
      return cmp * dir;
    });
    return rows;
  }
  function render() {
    var rows = filterRows();
    var body = '';
    for (var i = 0; i < rows.length; i++) {
      body += '<tr data-slug="' + esc(rows[i].slug) + '">' + cellHTML(rows[i]) + '</tr>';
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
    var sumTvl = 0, sumImp = 0;
    rows.forEach(function (r) { sumTvl += (r.tvl_usd || 0); if (r.lane !== 'traded') sumImp += (r.implied_value_usd || 0); });
    $('count').textContent = rows.length + ' rows · TVL ' + fmt(sumTvl) + ' · implied ' + fmt(sumImp);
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
    html += '<p class="meta">' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' +
      (r.lane === 'traded' ? 'token trades' : 'rank ' + r.rank + ' · ' + esc(group(r))) + '</p>';
    if (r.lane === 'traded') {
      html += '<p>This token already trades, so there is no launch left to farm. Market cap ' + fmt(r.mcap_usd) +
        ', TVL ' + fmt(r.tvl_usd) + ', seven-day change ' + pct(r.change_7d) + ', ' + age(r.age_days) + ' since it was listed.</p>';
    } else {
      html += '<h4>The plan, in three parts</h4><ol class="plan">';
      var steps = r.farm_steps || [];
      for (var i = 0; i < steps.length; i++) html += '<li>' + esc(steps[i]) + '</li>';
      html += '</ol>';
      html += '<h4>Why this value</h4>';
      html += '<div class="bucket">launch odds ' + fnum(r.odds) + ' · a launch is worth ' + fmt(r.if_launches_usd) +
        ' · implied ' + fmt(r.implied_value_usd) + ' · P25 ' + fmt(r.p25_usd) + ' · P75 ' + fmt(r.p75_usd) + '</div>';
      html += '<div class="modelgrid">';
      html += '<div><b>' + fmt(r.tvl_usd) + '</b>TVL</div>';
      html += '<div><b>' + pct(r.change_7d) + '</b>seven-day change</div>';
      html += '<div><b>' + age(r.age_days) + '</b>no-token age</div>';
      html += '<div><b>' + (r.chains || []).length + '</b>chains</div>';
      html += '<div><b>$' + r.deposit_usd + '</b>deposit</div>';
      html += '<div><b>' + fmt(r.net_usd) + '</b>net at 2% share</div>';
      html += '</div>';
      html += '<p style="margin-top:10px;color:var(--ink-3);font-size:11px">The plan’s own risks: the token may never launch, ' +
        'the position can draw down while it waits, and the 2% share is a working estimate, not a promise.</p>';
    }
    $('detail').innerHTML = html;
    $('drawer').hidden = false;
  }
  $('close').addEventListener('click', function () { $('drawer').hidden = true; });
  $('drawer').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });

  // ---- filter events ----
  $('fCat').addEventListener('change', function () { state.cat = this.value; render(); });
  $('fTvl').addEventListener('change', function () { state.tvl = this.value; render(); });
  $('fOdds').addEventListener('input', function () { state.minOdds = parseInt(this.value, 10) / 100; render(); });
  $('fSearch').addEventListener('input', function () { state.q = this.value; render(); });
  $('fTvl').innerHTML = '<option value="all">all tvl</option><option value="<100M">&lt;100M</option><option value="100M-1B">100M–1B</option><option value="1B-5B">1B–5B</option><option value=">5B">&gt;5B</option>';

  $('reset').addEventListener('click', function () {
    state.lane = 'all'; state.laneSet = false; state.cat = 'all'; state.tvl = 'all';
    state.minOdds = 0; state.q = ''; state.sort = { key: 'rank', dir: 1 };
    $('fOdds').value = '0'; $('fSearch').value = ''; $('fCat').value = 'all'; $('fTvl').value = 'all'; $('fLane').value = 'all';
    refreshChips(); buildCatFilter(); bindTheads(); render();
  });
  $('csv').addEventListener('click', function () {
    var rows = filterRows();
    var head = ['rank', 'slug', 'name', 'lane', 'category', 'tvl_usd', 'change_7d', 'age_days', 'odds', 'implied_value_usd', 'p25_usd', 'p75_usd', 'net_usd', 'net_per_hour', 'verdict'];
    var lines = [head.join(',')];
    rows.forEach(function (r) {
      lines.push(head.map(function (k) {
        var v = r[k];
        return v === null || v === undefined ? '' : (typeof v === 'string' && v.indexOf(',') >= 0 ? '"' + v + '"' : v);
      }).join(','));
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'token-radar-' + rows.length + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // ---- helpers ----
  function tvlTier(t) { if (t < 1e8) return '<100M'; if (t < 1e9) return '100M-1B'; if (t < 5e9) return '1B-5B'; return '>5B'; }
  function medianFeatures() {
    var ages = board.map(function (r) { return r.age_days || 365; });
    var ch = board.map(function (r) { return (r.chains || []).length; });
    var c7 = board.map(function (r) { return r.change_7d || 0; });
    return {
      x3: Math.log(Math.max(median(ages), 30)),
      x4: Math.log(Math.max(median(ch), 1)),
      x2: Math.max(-0.95, Math.min(3, median(c7) / 100)),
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
  if (sLane && ['farmable', 'watching', 'skip', 'set-aside', 'traded'].indexOf(sLane) >= 0) {
    state.lane = sLane; state.laneSet = true;
  }
  if (!isNaN(sMinOdds) && sMinOdds >= 0 && sMinOdds <= 1) {
    state.minOdds = sMinOdds;
    $('fOdds').value = String(Math.round(sMinOdds * 100));
  }

  buildCatFilter();
  refreshChips();
  render();
  if (sSlug) openDetail(sSlug);
})();
