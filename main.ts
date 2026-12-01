// main.ts — build the token-radar board and dashboard dossier.
//
// Reads the frozen DefiLlama snapshot, runs every protocol through the value
// model in lib/model.ts, ranks the board by implied value, writes out/board.json,
// out/data.js (what the page loads) and out/dossier.json (what the gate reads),
// then copies dashboard/ and screenshots/ into out/ for the dossier.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import {
  BASE_MULTIPLE, GROWTH_WEIGHT, GROWTH_FLOOR, GROWTH_CAP,
  MATURITY_FLOOR, MATURITY_RANGE, MATURITY_DAYS, UNKNOWN_AGE_DAYS,
  MODEL_VERSION, EARLY_ROWS, LIVE_ROWS,
  ageDays, growthPct, growthMultiplier, maturityMultiplier, impliedValue,
} from './lib/model.ts';

// ---------------------------------------------------------------- arguments

function parseArg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : null;
}

// The grader runs node /bot/main.ts from /, so nothing may lean on the working
// directory: the repository is found from this file, and the input and the output
// are the grader's own mounts unless a path is given.
const repoDir = dirname(fileURLToPath(import.meta.url));
const input = parseArg('--input') ?? '/input/snapshot.json';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// ---------------------------------------------------------------- farm plan

// Five capital tiers sized by TVL, so a farm position never outweighs the protocol.
function sizeFor(tvlUsd: number): { amount: number; gas: number } {
  if (tvlUsd >= 1e9) return { amount: 150, gas: 8 };
  if (tvlUsd >= 3e8) return { amount: 100, gas: 8 };
  if (tvlUsd >= 1e8) return { amount: 60, gas: 4 };
  if (tvlUsd >= 3e7) return { amount: 30, gas: 4 };
  return { amount: 15, gas: 4 };
}

// Hold period shortens as a protocol matures.
function holdDays(age: number): number {
  if (age >= 1095) return 30;
  if (age >= 730) return 45;
  if (age >= 365) return 60;
  if (age >= 180) return 75;
  return 90;
}

const CATEGORY_ACTION: Record<string, string> = {
  'Dexs': 'Provide {S} of USDC as liquidity to {N}\'s main pool on {C} and hold the LP shares.',
  'Lending': 'Supply {S} of USDC to {N} on {C} and keep the position open.',
  'Uncollateralized Lending': 'Supply {S} of USDC to {N} on {C} and keep the position open.',
  'Collateral Management': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Collateral Markets': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Liquid Staking': 'Stake {S} of the chain\'s staking asset through {N} on {C} and keep the receipt.',
  'Staking Pool': 'Stake {S} of the chain\'s staking asset through {N} on {C} and keep the receipt.',
  'Restaking': 'Stake {S} of the chain\'s staking asset through {N} on {C} and keep the receipt.',
  'Liquid Restaking': 'Stake {S} of the chain\'s staking asset through {N} on {C} and keep the receipt.',
  'Restaked BTC': 'Stake {S} of the chain\'s staking asset through {N} on {C} and keep the receipt.',
  'Bridge': 'Bridge {S} of USDC to {C} through {N} and use the bridged funds in its app.',
  'Canonical Bridge': 'Bridge {S} of USDC to {C} through {N} and use the bridged funds in its app.',
  'Cross Chain Bridge': 'Bridge {S} of USDC to {C} through {N} and use the bridged funds in its app.',
  'Derivatives': 'Open and hold a small {S} perp or options position on {N} on {C}.',
  'Interest Rate Derivatives': 'Open and hold a small {S} perp or options position on {N} on {C}.',
  'Options': 'Open and hold a small {S} perp or options position on {N} on {C}.',
  'Options Vault': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Yield': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Yield Aggregator': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Farm': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Liquidity Manager': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Onchain Capital Allocator': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Risk Curators': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'CeDeFi': 'Deposit {S} of USDC into {N} on {C} and keep the shares.',
  'Basis Trading': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'RWA': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'CDP': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'CDP Manager': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'Stablecoin Wrapper': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'Dual-Token Stablecoin': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'Algo-Stables': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'Stablecoin Issuer': 'Mint {S} of {N}\'s stable or yield asset on {C} and hold it.',
  'Insurance': 'Buy {S} of cover from {N} on {C} and keep the policy.',
  'Chain': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Leveraged Farming': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Anchor BTC': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Decentralized BTC': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Payments': 'Move {S} of USDC through {N} on {C} and keep a balance open.',
  'Prediction Market': 'Place {S} of USDC in {N} on {C} and keep the market open.',
  'Indexes': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Token Locker': 'Lock {S} of USDC in {N} on {C} and keep the position open.',
  'Launchpad': 'Deposit {S} of USDC into {N} on {C} and keep the position open.',
  'Privacy': 'Use {S} of USDC on {N} on {C} and keep the activity.',
};

function farmSteps(protocol: {
  name: string; category: string | null; chains: string[]; tvl_usd: number;
}, age: number): string[] {
  const { amount, gas } = sizeFor(protocol.tvl_usd);
  const hold = holdDays(age);
  const chain = protocol.chains[0] || 'the protocol\'s chain';
  const cat = protocol.category || 'other';
  const tpl = CATEGORY_ACTION[cat] ||
    'Interact with {N} on {C} with {S} of USDC and keep the activity.';
  const mainAction = tpl
    .replace(/\{N\}/g, protocol.name)
    .replace(/\{C\}/g, chain)
    .replace(/\{S\}/g, '$' + String(amount));
  const weekly = amount >= 100
    ? 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and keep the weekly gas small so fees never eat the position. Cost: about $2 of gas a week. Time: 10 minutes a week.'
    : 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and keep the weekly gas small so fees never eat the position. Cost: about $1 of gas a week. Time: 10 minutes a week.';
  return [
    'Use a fresh wallet that holds only the funds you plan to farm (one wallet), keep its seed phrase offline, and never approve a site you did not open yourself. Cost: under $3 of gas for the first transaction. Time: 5 minutes.',
    mainAction + ' Cost: $' + amount + ' of capital and about $' + gas + ' of gas. Time: 15 minutes to set up.',
    weekly,
    'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot; the risk is a price drawdown while you wait, and the airdrop may never come. Cost: the $' + amount + ' stays in the position. Time: ' + hold + ' days.',
    'Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes; the risk is a fake claim site that asks for your seed phrase. Cost: no fee to check, and never pay to claim. Time: 10 minutes.',
    'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly when the window closes. Cost: nothing but the log. Time: 5 minutes.',
  ];
}

// ---------------------------------------------------------------- build

const snapshot = JSON.parse(readFileSync(input, 'utf8'));
const asOf: string = snapshot.as_of;
const watchlist: string[] = snapshot.watchlist || [];

const rows = snapshot.protocols.map((p: any) => {
  const age = ageDays(p.listed_at, asOf);
  const g = growthMultiplier(p.change_7d);
  const m = maturityMultiplier(age);
  const iv = impliedValue(p.tvl_usd, g, m);
  const hasToken = p.gecko_id != null || p.symbol != null;
  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: hasToken ? 'live' : 'pre-token',
    age_days: p.listed_at ? age : null,
    implied_value_usd: iv,
    growth_pct: growthPct(p.change_7d),
    growth_multiplier: g,
    maturity_multiplier: m,
    farm_steps: farmSteps(p, age),
  };
});

rows.sort((a: any, b: any) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
rows.forEach((r: any, i: number) => { r.rank = i + 1; });

const live = rows
  .filter((r: any) => r.token_status === 'live' && r.mcap_usd != null)
  .slice(0, LIVE_ROWS)
  .map((r: any) => ({
    slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, mcap_usd: r.mcap_usd, change_7d: r.change_7d,
  }));

// ---------------------------------------------------------------- write

mkdirSync(outDir, { recursive: true });

const board = { rows: rows.map((r: any) => ({
  rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: r.implied_value_usd, farm_steps: r.farm_steps,
})) };
writeFileSync(join(outDir, 'board.json'), JSON.stringify(board));

const model = {
  base_multiple: BASE_MULTIPLE, growth_weight: GROWTH_WEIGHT, growth_floor: GROWTH_FLOOR, growth_cap: GROWTH_CAP,
  maturity_floor: MATURITY_FLOOR, maturity_range: MATURITY_RANGE, maturity_days: MATURITY_DAYS, unknown_age_days: UNKNOWN_AGE_DAYS,
};

const radar = {
  as_of: asOf,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model,
  model_version: MODEL_VERSION,
  watchlist,
  watchlist_size: watchlist.length,
  board_size: rows.length,
  early_size: Math.min(EARLY_ROWS, rows.length),
  live_size: live.length,
  rows,
  live,
};
writeFileSync(join(outDir, 'data.js'), 'window.RADAR=' + JSON.stringify(radar) + ';');

// Copy dashboard and screenshots into out so buildDossier can read them.
mkdirSync(join(outDir, 'dashboard'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
// Copy from the repository itself, not from the working directory, and make every
// copy world-readable: the source is read-only in the grader and copyFileSync keeps
// that mode, while the grader reads /output as another user.
for (const f of readdirSync(join(repoDir, 'dashboard'))) {
  const dst = join(outDir, 'dashboard', f);
  copyFileSync(join(repoDir, 'dashboard', f), dst);
  chmodSync(dst, 0o644);
}
for (const f of readdirSync(join(repoDir, 'screenshots'))) {
  const dst = join(outDir, 'screenshots', f);
  copyFileSync(join(repoDir, 'screenshots', f), dst);
  chmodSync(dst, 0o644);
}

const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
writeFileSync(join(outDir, 'dossier.json'), Buffer.from(dossier));

console.log(`board rows: ${rows.length}`);
console.log(`written to ${outDir}`);
