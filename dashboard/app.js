// dashboard/app.js — renders the ranked board and the per-protocol detail view.
// The model formula below mirrors lib/model.ts exactly (same constants, same
// expressions), so the detail view recomputes the board's implied value and can
// never contradict it.

(function () {
  'use strict';

  var R = window.RADAR;
  if (!R) return;

  // ---- model mirror (keep in lock-step with lib/model.ts) ----
  var BASE_MULTIPLE = 0.22;
  var GROWTH_WEIGHT = 0.4;
  var GROWTH_FLOOR = -40;
  var GROWTH_CAP = 80;
  var MATURITY_FLOOR = 0.65;
  var MATURITY_RANGE = 0.35;
  var MATURITY_DAYS = 1095;
  var UNKNOWN_AGE_DAYS = 365;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function floor4(v) { return Math.floor(v * 10000) / 10000; }

  function ageDays(listedAt, asOf) {
    if (!listedAt) return UNKNOWN_AGE_DAYS;
    var days = Math.floor((Date.parse(asOf + 'T00:00:00Z') - Date.parse(listedAt + 'T00:00:00Z')) / 86400000);
    return days < 0 ? 0 : days;
  }
  function growthPct(ch) { var raw = ch == null ? 0 : ch; return clamp(raw, GROWTH_FLOOR, GROWTH_CAP); }
  function growthMultiplier(ch) { return floor4(1 + (growthPct(ch) / 100) * GROWTH_WEIGHT); }
  function maturityMultiplier(age) { return age >= MATURITY_DAYS ? 1 : floor4(MATURITY_FLOOR + MATURITY_RANGE * (age / MATURITY_DAYS)); }
  function impliedValue(tvl, g, m) {
    var v = tvl * BASE_MULTIPLE * g * m;
    var rounded = Math.round(v);
    var positive = rounded < 1 ? 1 : rounded;
    return positive > 1e13 ? 1e13 : positive;
  }

  // ---- state ----
  var watchSet = {};
  R.watchlist_size = R.watchlist_size || 0;

  // ---- helpers ----
  function fmtUSD(n) {
    if (n == null) return '-';
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    return '$' + n.toLocaleString();
  }
  function fmtPct(n) {
    if (n == null) return '-';
    var s = n.toFixed(1) + '%';
    return n >= 0 ? '+' + s : s;
  }

  var catEl = document.getElementById('cat');
  var searchEl = document.getElementById('search');
  var watchEl = document.getElementById('watch');
  var liveEl = document.getElementById('live');
  var tbody = document.getElementById('rows');
  var detail = document.getElementById('detail');
  var statline = document.getElementById('statline');
  document.getElementById('meta').textContent = R.model_version + ' · as of ' + R.as_of
    + ' · ' + R.board_size + ' protocols';

  // category dropdown
  var cats = {};
  R.rows.forEach(function (r) { cats[r.category || 'Other'] = 1; });
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c;
    catEl.appendChild(o);
  });

  function matches(r, q, cat, watch, live) {
    if (cat && (r.category || 'Other') !== cat) return false;
    if (watch && R.watchlist && R.watchlist.indexOf(r.slug) < 0) return false;
    if (live && r.token_status !== 'live') return false;
    if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }

  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var cat = catEl.value;
    var watch = watchEl.checked;
    var live = liveEl.checked;
    var rows = R.rows.filter(function (r) { return matches(r, q, cat, watch, live); });
    tbody.innerHTML = '';
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td class="num">' + r.rank + '</td>' +
        '<td>' + escapeHtml(r.name) + (R.watchlist && R.watchlist.indexOf(r.slug) >= 0 ? '<span class="watchmark" title="watchlist">watch</span>' : '') + '</td>' +
        '<td>' + escapeHtml(r.category || 'Other') + '</td>' +
        '<td class="num">' + fmtUSD(r.tvl_usd) + '</td>' +
        '<td class="num pct ' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num iv">' + fmtUSD(r.implied_value_usd) + '</td>';
      tr.addEventListener('click', function () { showDetail(r); });
      tbody.appendChild(tr);
    });
    statline.textContent = rows.length + ' of ' + R.board_size + ' protocols';
    document.getElementById('meta').textContent;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showDetail(r) {
    var age = ageDays(r.listed_at, R.as_of);
    var g = growthMultiplier(r.change_7d);
    var m = maturityMultiplier(age);
    var iv = impliedValue(r.tvl_usd, g, m);
    document.getElementById('d-name').textContent = r.name;
    document.getElementById('d-sub').textContent =
      (r.category || 'Other') + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' …' : '');
    document.getElementById('d-iv').textContent = fmtUSD(iv);
    document.getElementById('d-base').textContent = BASE_MULTIPLE.toFixed(2) + 'x';
    document.getElementById('d-growth').textContent = fmtPct(r.change_7d) + ' → ×' + g.toFixed(4);
    document.getElementById('d-maturity').textContent = '×' + m.toFixed(4);
    document.getElementById('d-age').textContent = (r.age_days == null ? UNKNOWN_AGE_DAYS + ' (assumed)' : r.age_days + ' days');
    document.getElementById('d-status').textContent = r.token_status === 'live' ? 'live token' : 'pre-token';
    var ol = document.getElementById('d-steps');
    ol.innerHTML = '';
    r.farm_steps.forEach(function (s) {
      var li = document.createElement('li');
      li.textContent = s;
      ol.appendChild(li);
    });
    detail.classList.remove('hidden');
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // deep-link support: `?cat=`, `?q=` preselect filters; `#slug` opens a detail
  var qp = new URLSearchParams(location.search);
  if (qp.get('cat')) catEl.value = qp.get('cat');
  if (qp.get('q')) searchEl.value = qp.get('q');
  var hashSlug = decodeURIComponent((location.hash || '').replace(/^#/, ''));

  searchEl.addEventListener('input', render);
  catEl.addEventListener('change', render);
  watchEl.addEventListener('change', render);
  liveEl.addEventListener('change', render);
  document.getElementById('close').addEventListener('click', function () {
    detail.classList.add('hidden');
  });

  render();
  if (hashSlug) {
    var target = R.rows.filter(function (r) { return r.slug === hashSlug; })[0];
    if (target) showDetail(target);
  }
})();
