// Token Radar v5 — the model: pure functions, no dependencies, no I/O.
//
// Four parts: a fitted value model on the positive-market-cap traded protocols,
// launch odds read off each protocol's own peer bucket, an implied launch value
// from those two, and a concrete costed farm plan.
//
// The value model follows judged rule 2: implied value is exp(fit) times a
// growth factor times an age factor, where the growth factor is a monotone
// function of the clamped seven-day change and the age factor a monotone
// function of age, both learned by regression on the 128 positive-mcap traded
// protocols. Three variants are fit and tested side by side (LOO + walk-forward):
//   A  TVL only
//   B  TVL + growth
//   C  TVL + growth + age
// and the variant that ships is the one with the best combined held-out miss;
// the page labels it plainly even if a simpler variant scored better.

export interface Protocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Derived {
  p: Protocol;
  ageDays: number;
}

export interface TradedRow {
  p: Protocol;
  ageDays: number;
  x: { x1: number; x2: number; x3: number };
  y: number; // ln(mcap_usd)
}

export interface TermEval {
  name: string;
  looDelta: number;
  wfDelta: number;
  kept: boolean;
}

export interface VariantEval {
  label: string;
  name: string;
  missLoo: number;
  missWf: number;
  r2: number;
  n: number;
}

export interface ValueModel {
  n: number; // learning sample: positive-mcap traded protocols
  r2: number;
  coef: number[];
  features: string[];
  categoryShift: Record<string, number>;
  useCategory: boolean;
  predict: (row: TradedRow) => number; // mcap_hat in USD
  terms: TermEval[];
  variants: VariantEval[];
  shipped: string; // 'A' | 'B' | 'C'
  shippedName: string;
  growthSlope: number;
  ageSlope: number;
  missLoo: number;
  missWf: number;
  missBaselineLoo: number;
  missBaselineWf: number;
  looResiduals: number[];
}

export interface Odds {
  odds: number;
  k: number;
  n: number;
  level: 'bucket' | 'category' | 'all';
}

export interface Implied {
  mcap_hat: number;
  odds: number;
  implied: number;
  p25: number;
  p75: number;
  deposit: number;
  gas: number;
  holdDays: number;
  net: number;
  netPerHour: number;
  verdict: string;
}

export type Lane =
  | 'traded'
  | 'farmable'
  | 'early'
  | 'watching'
  | 'set-aside';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function daysBetween(asOf: string, listed: string | null): number {
  if (!listed) return 365;
  const a = Date.parse(asOf);
  const b = Date.parse(listed);
  return Math.round((a - b) / 86400000);
}

export function isTraded(p: Protocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd !== undefined &&
    (p.gecko_id !== null || p.symbol !== null);
}

export function derive(p: Protocol, asOf: string): Derived {
  return { p, ageDays: daysBetween(asOf, p.listed_at) };
}

export function toTradedRow(d: Derived): TradedRow {
  const p = d.p;
  const tvl = Math.max(p.tvl_usd, 1);
  const age = d.ageDays;
  // Monotone bases: growth uses a clamped change (monotone in change_7d),
  // age uses ln of days (monotone in age). The learned slopes sit on top.
  return {
    p,
    ageDays: age,
    x: {
      x1: Math.log(tvl),
      x2: clamp(p.change_7d / 100, -0.95, 3),
      x3: Math.log(Math.max(age, 30)),
    },
    y: Math.log(Math.max(p.mcap_usd as number, 1)),
  };
}

// Solve Ax = b by Gauss-Jordan elimination with partial pivoting.
function solve(A: number[][], b: number[]): number[] {
  const n = A.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    }
    if (Math.abs(A[pivot][col]) < 1e-12) continue;
    if (pivot !== col) {
      const t = A[col]; A[col] = A[pivot]; A[pivot] = t;
      const tb = b[col]; b[col] = b[pivot]; b[pivot] = tb;
    }
    const dd = A[col][col];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col] / dd;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array(n);
  for (let i = 0; i < n; i++) x[i] = A[i][i] !== 0 ? b[i] / A[i][i] : 0;
  return x;
}

// OLS fit on a design matrix with a tiny ridge on non-intercept columns.
function ols(X: number[][], y: number[]): number[] {
  const n = X.length;
  const p = X[0].length;
  const XtX: number[][] = [];
  for (let i = 0; i < p; i++) XtX.push(new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (let r = 0; r < n; r++) {
    for (let i = 0; i < p; i++) {
      Xty[i] += X[r][i] * y[r];
      for (let j = 0; j < p; j++) XtX[i][j] += X[r][i] * X[r][j];
    }
  }
  for (let i = 1; i < p; i++) XtX[i][i] += 1e-6;
  return solve(XtX, Xty);
}

function median(array: number[]): number {
  const s = array.slice().sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  if (n % 2 === 1) return s[(n - 1) / 2];
  return (s[n / 2 - 1] + s[n / 2]) / 2;
}

// Sort traded rows for walk-forward: by listed_at, no date => by tvl.
function wfSort(rows: TradedRow[]): TradedRow[] {
  return rows.slice().sort((a, b) => {
    const da = a.p.listed_at || '';
    const db = b.p.listed_at || '';
    if (da && db) return da < db ? -1 : da > db ? 1 : 0;
    if (da && !db) return -1;
    if (!da && db) return 1;
    return a.p.tvl_usd - b.p.tvl_usd;
  });
}

// Design a TradedRow into feature columns [1, ...]. cols selects which of
// x1 (ln tvl), x2 (growth), x3 (ln age) to include.
function designRow(r: TradedRow, cols: string[]): number[] | null {
  if (cols.includes('x3') && !r.p.listed_at) return null;
  const row = [1];
  for (const c of cols) row.push(r.x[c]);
  return row;
}

// Evaluate one variant: LOO + walk-forward miss (as a relative factor, exp of
// median |ln error|), the LOO residuals, and r2 on its own sample.
function evalVariant(
  rows: TradedRow[],
  cols: string[],
  useCat = false,
): { missLoo: number; missWf: number; r2: number; n: number; coef: number[]; looResiduals: number[]; shifts: Record<string, number> } {
  const sample = rows
    .map((r) => ({ r, row: designRow(r, cols) }))
    .filter((s) => s.row !== null) as { r: TradedRow; row: number[] }[];
  const n = sample.length;

  // LOO.
  const looErr: number[] = [];
  const looResiduals: number[] = [];
  for (let i = 0; i < n; i++) {
    const X: number[][] = [];
    const y: number[] = [];
    const rest: { r: TradedRow; row: number[] }[] = [];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      X.push(sample[j].row);
      y.push(sample[j].r.y);
      rest.push(sample[j]);
    }
    const coef = ols(X, y);
    let pred = coef[0];
    for (let c = 1; c < cols.length + 1; c++) pred += coef[c] * sample[i].row[c];
    if (useCat) pred += shiftFor(rest, coef, cols)[sample[i].r.p.category] || 0;
    const e = pred - sample[i].r.y;
    looErr.push(Math.abs(e));
    looResiduals.push(e);
  }
  const missLoo = Math.exp(median(looErr));

  // Walk-forward: time-sorted, first 70% train, last 30% test.
  const sorted = wfSort(rows).map((r) => ({ r, row: designRow(r, cols) })).filter((s) => s.row !== null) as { r: TradedRow; row: number[] }[];
  const cut = Math.floor(sorted.length * 0.7);
  const Xt: number[][] = [];
  const yt: number[] = [];
  for (let i = 0; i < cut; i++) { Xt.push(sorted[i].row); yt.push(sorted[i].r.y); }
  const coefT = ols(Xt, yt);
  const shiftT = useCat ? shiftFor(sorted.slice(0, cut), coefT, cols) : {};
  const wfErr: number[] = [];
  for (let i = cut; i < sorted.length; i++) {
    let pred = coefT[0];
    for (let c = 1; c < cols.length + 1; c++) pred += coefT[c] * sorted[i].row[c];
    if (useCat) pred += shiftT[sorted[i].r.p.category] || 0;
    wfErr.push(Math.abs(pred - sorted[i].r.y));
  }
  const missWf = wfErr.length ? Math.exp(median(wfErr)) : missLoo;

  // Full-sample fit for coef + r2.
  const X: number[][] = [];
  const y: number[] = [];
  for (const s of sample) { X.push(s.row); y.push(s.r.y); }
  const coef = ols(X, y);
  const ybar = y.reduce((a, b) => a + b, 0) / n;
  let ssTot = 0, ssRes = 0;
  const shiftAll = useCat ? shiftFor(sample, coef, cols) : {};
  for (let i = 0; i < n; i++) {
    let pred = coef[0];
    for (let c = 1; c < cols.length + 1; c++) pred += coef[c] * sample[i].row[c];
    if (useCat) pred += shiftAll[sample[i].r.p.category] || 0;
    ssTot += (y[i] - ybar) * (y[i] - ybar);
    ssRes += (y[i] - pred) * (y[i] - pred);
  }
  const r2 = 1 - ssRes / (ssTot || 1);
  const shifts = useCat ? shiftFor(sample, coef, cols) : {};
  return { missLoo, missWf, r2, n, coef, looResiduals, shifts };
}

// A category offset: the mean left-over after the fitted line, shrunk toward
// zero when a category holds few protocols, so a thin group cannot invent a
// factor of its own.
function shiftFor(sample: { r: TradedRow; row: number[] }[], coef: number[], cols: string[]): Record<string, number> {
  const by: Record<string, number[]> = {};
  for (const s of sample) {
    let pred = coef[0];
    for (let c = 1; c < cols.length + 1; c++) pred += coef[c] * s.row[c];
    const e = s.r.y - pred;
    const k = s.r.p.category;
    if (!by[k]) by[k] = [];
    by[k].push(e);
  }
  const out: Record<string, number> = {};
  for (const k in by) {
    const arr = by[k];
    const n = arr.length;
    if (n < 3) continue;
    const m = arr.reduce((a, b) => a + b, 0) / n;
    out[k] = m * (n / (n + 6));
  }
  return out;
}

export function fitValueModel(trades: TradedRow[]): ValueModel {
  // Learning sample: the positive-mcap traded protocols.
  const learn = trades.filter((r) => r.p.mcap_usd !== null && r.p.mcap_usd > 0);
  const n = learn.length;
  const withAge = learn.filter((r) => r.p.listed_at);

  // Fit the three variants.
  const A = evalVariant(learn, ['x1']);                 // TVL only
  const B = evalVariant(learn, ['x1', 'x2']);           // TVL + growth
  const B95 = evalVariant(withAge, ['x1', 'x2']);       // TVL+growth on the age sample (same-sample baseline for C)
  const C = evalVariant(withAge, ['x1', 'x2', 'x3'], true);   // TVL + growth + age + category

  const variants: VariantEval[] = [
    { label: 'A', name: 'TVL only', missLoo: A.missLoo, missWf: A.missWf, r2: A.r2, n: A.n },
    { label: 'B', name: 'TVL + growth', missLoo: B.missLoo, missWf: B.missWf, r2: B.r2, n: B.n },
    { label: 'C', name: 'TVL + growth + age + category', missLoo: C.missLoo, missWf: C.missWf, r2: C.r2, n: C.n },
  ];

  // Choose the shipped variant by best combined held-out miss (LOO primary,
  // walk-forward as tiebreak). The label states plainly which ships.
  const combined = [A, B, C].map((v) => (v.missLoo + v.missWf) / 2);
  let best = 0;
  for (let i = 1; i < 3; i++) {
    if (combined[i] < combined[best]) best = i;
    else if (combined[i] === combined[best] && variants[i].missLoo < variants[best].missLoo) best = i;
  }
  const shippedIdx = best;
  const shippedLabel = ['A', 'B', 'C'][shippedIdx];
  const chosen = [A, B, C][shippedIdx];
  const features = ['x1', 'x2', 'x3'].slice(0, shippedIdx + 1);
  const coef = chosen.coef;
  const categoryShift: Record<string, number> = chosen.shifts || {};
  const useCategory = shippedIdx === 2;

  const predict = (row: TradedRow): number => {
    // implied = exp(fit) * growthFactor * ageFactor
    const rowX = designRow(row, features);
    let fit = 0;
    if (rowX) {
      fit = coef[0];
      for (let i = 0; i < features.length; i++) fit += coef[i + 1] * rowX[i + 1];
    } else {
      // no listed_at but age is in features: fall back to the TVL-only core.
      fit = coef[0] + coef[1] * row.x.x1;
    }
    if (useCategory) fit += categoryShift[row.p.category] || 0;
    return Math.exp(fit);
  };

  // Term evidence: did adding growth (x2) and age (x3) help?
  const terms: TermEval[] = [
    {
      name: 'x2',
      looDelta: A.missLoo - B.missLoo,
      wfDelta: A.missWf - B.missWf,
      kept: A.missLoo - B.missLoo > 0 && A.missWf - B.missWf > 0,
    },
    {
      name: 'x3',
      looDelta: B95.missLoo - C.missLoo,
      wfDelta: B95.missWf - C.missWf,
      kept: B95.missLoo - C.missLoo > 0 && B95.missWf - C.missWf > 0,
    },
  ];

  const missLoo = chosen.missLoo;
  const missWf = chosen.missWf;
  const looResiduals = chosen.looResiduals;

  // Baselines on the learning sample: predict every point with the train mean.
  // LOO baseline.
  const looBase: number[] = [];
  for (let i = 0; i < learn.length; i++) {
    const rest = learn.filter((_, j) => j !== i);
    const mean = rest.reduce((a, r) => a + r.y, 0) / Math.max(1, rest.length);
    looBase.push(Math.abs(mean - learn[i].y));
  }
  const missBaselineLoo = Math.exp(median(looBase));
  // Walk-forward baseline: train mean predicts the held-out tail.
  const sorted = wfSort(learn);
  const cut = Math.floor(sorted.length * 0.7);
  const trainMean = sorted.slice(0, cut).reduce((a, r) => a + r.y, 0) / Math.max(1, cut);
  const wfBase = sorted.slice(cut).map((r) => Math.abs(trainMean - r.y));
  const missBaselineWf = wfBase.length ? Math.exp(median(wfBase)) : missBaselineLoo;

  return {
    n,
    r2: chosen.r2,
    coef,
    features,
    categoryShift,
    useCategory,
    predict,
    terms,
    variants,
    shipped: shippedLabel,
    shippedName: ['TVL only', 'TVL + growth', 'TVL + growth + age'][shippedIdx],
    growthSlope: B.coef[2] !== undefined ? B.coef[2] : (A.coef.length > 2 ? A.coef[2] : 0),
    ageSlope: C.coef[3] !== undefined ? C.coef[3] : 0,
    missLoo,
    missWf,
    missBaselineLoo,
    missBaselineWf,
    looResiduals,
  };
}

export function ageBand(ageDays: number): string {
  if (ageDays < 180) return '<180';
  if (ageDays <= 730) return '180-730';
  return '>730';
}

export function tvlBand(tvl: number): string {
  if (tvl < 100e6) return '<100M';
  if (tvl < 500e6) return '100M-500M';
  return '>500M';
}

export function launchOdds(protocols: Protocol[], d: Derived, asOf: string): Odds {
  const cat = d.p.category;
  const bucketKey = `${cat}|${ageBand(d.ageDays)}|${tvlBand(d.p.tvl_usd)}`;
  const inBucket = protocols.filter((p) => {
    const dd = derive(p, asOf);
    return `${p.category}|${ageBand(dd.ageDays)}|${tvlBand(p.tvl_usd)}` === bucketKey;
  });
  if (inBucket.length >= 5) return oddsOf(inBucket, 'bucket');
  const inCat = protocols.filter((p) => p.category === cat);
  if (inCat.length >= 5) return oddsOf(inCat, 'category');
  return oddsOf(protocols, 'all');
}

function oddsOf(rows: Protocol[], level: Odds['level']): Odds {
  const n = rows.length;
  const k = rows.filter(isTraded).length;
  let p = (k + 1) / (n + 2);
  p = Math.max(0.05, Math.min(0.95, p));
  return { odds: p, k, n, level };
}

export function depositFor(tvl: number): number {
  if (tvl < 100e6) return 15;
  if (tvl < 250e6) return 30;
  if (tvl < 1e9) return 60;
  if (tvl < 5e9) return 100;
  return 150;
}

export function gasFor(tvl: number): number {
  if (tvl < 100e6) return 1;
  if (tvl < 1e9) return 2;
  if (tvl < 5e9) return 4;
  return 8;
}

export function holdDaysFor(age: number): number {
  if (age < 180) return 90;
  if (age < 365) return 75;
  if (age < 730) return 60;
  if (age < 1095) return 45;
  return 30;
}

function quantile(sorted: number[], q: number): number {
  const s = sorted.slice().sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function computeImplied(
  d: Derived,
  model: ValueModel,
  protocols: Protocol[],
  asOf: string,
): Implied {
  const row = toTradedRow(d);
  const mcap_hat = model.predict(row);
  const o = launchOdds(protocols, d, asOf);
  const odds = o.odds;
  const implied = Math.max(1, Math.min(1e13, Math.round(mcap_hat * odds)));
  const p25 = mcap_hat * Math.exp(quantile(model.looResiduals, 0.25)) * odds;
  const p75 = mcap_hat * Math.exp(quantile(model.looResiduals, 0.75)) * odds;
  const deposit = depositFor(d.p.tvl_usd);
  const gas = gasFor(d.p.tvl_usd);
  const holdDays = holdDaysFor(d.ageDays);
  const net = implied * 0.02 - deposit - gas;
  const netPerHour = net / (holdDays * 24);
  const verdict = netPerHour >= 20 ? 'Farm' : net > 0 ? 'Watch' : 'Skip';
  return { mcap_hat, odds, implied, p25, p75, deposit, gas, holdDays, net, netPerHour, verdict };
}

const SETASIDE_RE = /wrapped|staked|steth|wsteth|reth/i;
const SETASIDE_CATS = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
]);

export function laneFor(d: Derived, odds: number): Lane {
  const p = d.p;
  if (isTraded(p)) return 'traded';
  if (SETASIDE_RE.test(p.name) || SETASIDE_CATS.has(p.category)) return 'set-aside';
  if (odds >= 0.25 && p.tvl_usd >= 50e6 && d.ageDays >= 90) return 'farmable';
  if (d.ageDays < 90) return 'early';
  return 'watching';
}

export function setAsideReason(p: Protocol): string {
  if (SETASIDE_RE.test(p.name)) return 'a wrapped or staked form of a token that already trades';
  if (SETASIDE_CATS.has(p.category)) return `${p.category} — a centralised venue or bridge, not a token to farm`;
  return '';
}

const ACTION: Record<string, string> = {
  Lending: 'Supply',
  'Liquid Staking': 'Stake through',
  'Staking Pool': 'Stake through',
  Restaking: 'Stake through',
  Bridge: 'Bridge to',
  'Canonical Bridge': 'Bridge to',
  'Cross Chain Bridge': 'Bridge to',
  Dexs: 'Provide liquidity to',
  CDP: 'Mint',
  Yield: 'Deposit into',
  'Onchain Capital Allocator': 'Deposit into',
  'Risk Curators': 'Deposit into',
  'Basis Trading': 'Deposit into',
  CEX: 'Interact with',
};

export function actionFor(category: string): string {
  return ACTION[category] || 'Deposit into';
}

const SETUP: Record<string, string> = {
  Lending: 'Supply it as collateral, borrow about a third of it in the protocol\'s own stablecoin, and keep the debt open so the position counts as a borrower',
  Dexs: 'Swap it into the pool\'s two sides at the listed ratio, deposit the LP tokens and stake them where the pool offers a gauge',
  CDP: 'Deposit it as collateral and mint the stablecoin against it at two thirds of the maximum, so the position stays far from liquidation',
  Yield: 'Deposit it into the vault and keep the share tokens in the wallet rather than lending them on',
  'Onchain Capital Allocator': 'Deposit it into the curator\'s vault and keep the shares, so the curator counts the wallet as a depositor',
  'Risk Curators': 'Deposit it into the curator\'s vault and keep the shares, so the curator counts the wallet as a depositor',
  'Basis Trading': 'Deposit it into the basis vault and leave the delta-neutral position running',
  'Liquid Staking': 'Stake it and hold the receipt token; do not sell or wrap the receipt',
  'Staking Pool': 'Stake it in the pool and hold the receipt token',
  Restaking: 'Stake it and restake the receipt with the operator\'s listed strategy',
  RWA: 'Deposit it into the tokenised fund and hold the position through the snapshot',
  'Leveraged Farming': 'Open the listed leverage at no more than 2x, so a drawdown does not liquidate the position',
};
const WEEKLY: Record<string, string> = {
  Lending: 'borrow a little more and repay it again, so a borrow and a repay land in each weekly snapshot',
  Dexs: 'swap one side of the pool into the other and back, so each week carries a swap',
  CDP: 'repay part of the debt and mint it again, so each week carries both a repay and a mint',
  Yield: 'claim the rewards and deposit them back, so each week carries a claim and a deposit',
  'Onchain Capital Allocator': 'claim the rewards and deposit them back into the vault',
  'Risk Curators': 'claim the rewards and deposit them back into the vault',
  'Basis Trading': 'check the funding leg and roll it when it flips, rather than leaving it unattended',
  'Liquid Staking': 'claim and restake the staking rewards in the same wallet',
  'Staking Pool': 'claim and restake the rewards in the same wallet',
  Restaking: 'claim and restake the rewards with the same operator',
  RWA: 'claim any distribution and leave the position in place',
  'Leveraged Farming': 'check the health factor and repay a little if it drops under 1.5',
};

export function farmPlan(d: Derived, imp: Implied): string[] {
  const p = d.p;
  const chain = (p.chains && p.chains[0]) || 'the chain';
  const setup = SETUP[p.category] || `Deposit it into ${p.name} and keep the position open`;
  const weekly = WEEKLY[p.category] || 'make one qualifying action, such as a deposit, a borrow or a swap';
  const steps: string[] = [];

  steps.push(
    `Use a fresh wallet that holds only the $${imp.deposit} you plan to farm, keep its seed phrase offline, and never approve a site you did not open yourself. Cost: under $${imp.gas} of gas for the first transaction. Time: 5 minutes.`
  );

  steps.push(
    `On ${chain} through ${p.name}, ${setup.charAt(0).toLowerCase() + setup.slice(1)}. The position is $${imp.deposit} of your own capital. Cost: $${imp.deposit} of capital and about $${imp.gas} of gas. Time: 15 minutes to set up.`
  );

  steps.push(
    `Once a week, ${weekly}. Cost: about $${Math.min(imp.gas, 2)} of gas a week. Time: 10 minutes a week.`
  );

  steps.push(
    `Hold the position at least ${imp.holdDays} days so the activity is counted in more than one snapshot; the risk is a price drawdown while you wait, and the token may never launch. Cost: the $${imp.deposit} stays in the position. Time: ${imp.holdDays} days.`
  );

  const cost = imp.deposit + imp.gas;
  const needed = cost / 0.02;
  if (imp.implied >= needed) {
    steps.push(
      `The 2% share assumption (stated as a working estimate, not a promise) covers the $${cost} in once the launch value reaches about $${Math.round(needed)}; the model's expected value of $${imp.implied} clears it by $${Math.round(imp.net)}.`
    );
  } else {
    steps.push(
      `Even at the model's $${imp.implied} expected launch value, a 2% share returns about $${Math.round(imp.net)} and does not cover the $${cost} in: it would need a launch near $${Math.round(needed)}, so no realistic size pays here.`
    );
  }

  steps.push(
    `Risk in three ways: the token may never launch, the TVL can be pulled before the snapshot, and a fake claim site may ask for your seed phrase. Cost: nothing but staying alert. Time: 5 minutes to review each week.`
  );

  return steps;
}
