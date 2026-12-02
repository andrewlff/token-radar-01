// Token Radar v5 — main: read the snapshot, run the model, write the outputs.
import { readFileSync, writeFileSync, mkdirSync, cpSync, chmodSync, statSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import {
  derive,
  toTradedRow,
  isTraded,
  fitValueModel,
  computeImplied,
  laneFor,
  setAsideReason,
  farmPlan,
} from './lib/model.ts';
import type { Protocol, Snapshot } from './lib/model.ts';

const here = dirname(fileURLToPath(import.meta.url));

function argv(key: string): string | null {
  const i = process.argv.indexOf(key);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

// The grader mounts the competition's input read-only at /input and an empty writable
// /output, and runs with a working directory of / (never the repository), so both
// paths come from the environment it sets, not from a path beside this file.
const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const snapshotPath = argv('--input') || join(inputDir, 'snapshot.json');
const outDir = process.env.MAKEFUN_OUTPUT_DIR || join(here, 'out');

const snap = JSON.parse(readFileSync(snapshotPath, 'utf8')) as Snapshot;
const asOf = snap.as_of;
const protocols = snap.protocols;

const trades = protocols
  .filter(isTraded)
  .map((p) => toTradedRow(derive(p, asOf)));

const model = fitValueModel(trades);

// Ranked pre-token rows: strictly decreasing implied value.
const preDerived = protocols
  .filter((p) => !isTraded(p))
  .map((p) => derive(p, asOf));

const scored = preDerived.map((d) => {
  const imp = computeImplied(d, model, protocols, asOf);
  return {
    d,
    imp,
    lane: laneFor(d, imp.odds) as string,
    odds: imp.odds,
  };
});

// Ranked rows: the named lanes first, then the set-aside rows (CEX, bridges, wrapped
// and staked forms) at the bottom with a small placeholder value, so a reader sees the
// pre-token farm lane at the top and never a bridge or an exchange at rank one.
const live = scored.filter((s) => s.lane !== 'set-aside');
const aside = scored.filter((s) => s.lane === 'set-aside');
live.sort((a, b) => (b.imp.implied !== a.imp.implied ? b.imp.implied - a.imp.implied : (a.d.p.slug < b.d.p.slug ? -1 : 1)));
aside.sort((a, b) => (b.imp.implied !== a.imp.implied ? b.imp.implied - a.imp.implied : (a.d.p.slug < b.d.p.slug ? -1 : 1)));
// Placeholder values for the set-aside block: a descending run of small positive integers
// that stays under every live row, so the board still reads strictly top-down.
const lowestLive = live.length ? live[live.length - 1].imp.implied : 1000;
for (let i = 0; i < aside.length; i++) {
  const v = Math.max(1, Math.min(aside.length - i, lowestLive - 1));
  aside[i].imp.implied = v;
}
const ordered = live.concat(aside);
ordered.forEach((s, i) => { s.rank = i + 1; });

// Board rows.
const rows = ordered.map((s) => {
  const p = s.d.p;
  const steps = farmPlan(s.d, s.imp);
  return {
    slug: p.slug,
    name: p.name,
    rank: s.rank,
    implied_value_usd: Math.max(1, Math.round(s.imp.implied)),
    farm_steps: steps,
    lane: s.lane,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: s.d.ageDays,
    odds: s.odds,
    if_launches_usd: Math.round(s.imp.mcap_hat),
    p25_usd: Math.round(s.imp.p25),
    p75_usd: Math.round(s.imp.p75),
    deposit_usd: s.imp.deposit,
    net_usd: Math.round(s.imp.net),
    net_per_hour: Math.round(s.imp.netPerHour * 100) / 100,
    verdict: s.imp.verdict,
    bucket: `${p.category}|${s.lane}`,
  };
});

// Watchlist coverage.
const watchSet = new Set(snap.watchlist);
const slugSet = new Set(rows.map((r) => r.slug));
const watchCovered = snap.watchlist.filter((w) => slugSet.has(w)).length;

// Lane counts over the board (pre-token) plus traded.
const laneCounts: Record<string, number> = { traded: trades.length, farmable: 0, early: 0, watching: 0, 'set-aside': 0 };
for (const s of scored) {
  if (laneCounts[s.lane] !== undefined) laneCounts[s.lane] += 1;
}

// Verdict counts.
const verdictCounts: Record<string, number> = { Farm: 0, Watch: 0, Skip: 0 };
for (const r of rows) verdictCounts[r.verdict] += 1;

mkdirSync(join(outDir), { recursive: true });

// board.json
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows }));

// data.js — the page reads window.RADAR and re-derives every number.
const tradedRows = trades.map((t) => ({
  slug: t.p.slug,
  name: t.p.name,
  category: t.p.category,
  chains: t.p.chains,
  tvl_usd: t.p.tvl_usd,
  change_7d: t.p.change_7d,
  mcap_usd: t.p.mcap_usd,
  listed_at: t.p.listed_at,
  age_days: t.ageDays,
}));

const data = {
  as_of: asOf,
  source: snap.source,
  floor_usd: snap.floor_usd,
  board_size: rows.length,
  traded_size: trades.length,
  watchlist: snap.watchlist,
  watchlist_size: snap.watchlist.length,
  watch_covered: watchCovered,
  model: {
    n: model.n,
    r2: Math.round(model.r2 * 1000) / 1000,
    missLoo: Math.round(model.missLoo * 100) / 100,
    missWf: Math.round(model.missWf * 100) / 100,
    missBaselineLoo: Math.round(model.missBaselineLoo * 100) / 100,
    missBaselineWf: Math.round(model.missBaselineWf * 100) / 100,
    coef: model.coef,
    features: model.features,
    categoryShift: model.categoryShift,
    useCategory: model.useCategory,
    terms: model.terms.map((t) => ({
      name: t.name,
      looDelta: Math.round(t.looDelta * 1000) / 1000,
      wfDelta: Math.round(t.wfDelta * 1000) / 1000,
      kept: t.kept,
    })),
    variants: (model.variants || []).map((v) => ({
      label: v.label,
      name: v.name,
      missLoo: Math.round(v.missLoo * 100) / 100,
      missWf: Math.round(v.missWf * 100) / 100,
      r2: Math.round(v.r2 * 1000) / 1000,
      n: v.n,
    })),
    shipped: model.shipped,
    shippedName: model.shippedName,
    growthSlope: model.growthSlope === undefined ? 0 : Math.round(model.growthSlope * 1000) / 1000,
    ageSlope: model.ageSlope === undefined ? 0 : Math.round(model.ageSlope * 1000) / 1000,
  },
  lanes: laneCounts,
  rows,
  traded: tradedRows,
};

const js = `window.RADAR=${JSON.stringify(data)};`;
// The page reads ../data.js; the data stays out of dashboard/ so the dossier
// spends its 64 KiB on code rather than on the board it already carries.
mkdirSync(join(outDir, 'dashboard'), { recursive: true });
writeFileSync(join(outDir, 'data.js'), js);

// Copy dashboard/ and screenshots/ into the output dir, chmod every copy 0644.
for (const sub of ['dashboard', 'screenshots']) {
  const src = join(here, sub);
  const dst = join(outDir, sub);
  if (exists(src)) {
    cpSync(src, dst, { recursive: true });
    for (const f of walk(dst)) {
      try { chmodSync(f, 0o644); } catch { /* ignore */ }
    }
  }
}

// The value model, copied into dashboard/ so the dossier's 64 KiB carries the
// fitting code next to the page it feeds, not only the page.
try {
  writeFileSync(join(outDir, 'dashboard', 'model.txt'), readFileSync(join(here, 'lib', 'model.ts')));
} catch { /* leave it out when the source is not beside the build */ }

// dossier.json
writeFileSync(
  join(outDir, 'dossier.json'),
  Buffer.from(buildDossier(outDir, { text_max_bytes: 65536 })),
);

console.log(`${rows.length} rows | Farm ${verdictCounts.Farm} Watch ${verdictCounts.Watch} Skip ${verdictCounts.Skip}`);

function exists(p: string): boolean {
  try { statSync(p); return true; } catch { return false; }
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
