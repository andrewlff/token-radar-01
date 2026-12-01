// lib/model.ts — the token-radar value model.
//
// One explainable formula turns a frozen DefiLlama snapshot into an implied
// value for every protocol. It is three factors multiplied together, each one
// a stated constant in this file, so the model is auditable line by line.
//
//   implied_value_usd = tvl_usd * base_multiple * growth_multiplier * maturity_multiplier
//
// - base_multiple     : how much of a protocol's TVL a prospective token is worth.
// - growth_multiplier : the 7-day TVL trend, clamped and weighted; momentum is a
//                       small, bounded bump, never a jackpot.
// - maturity_multiplier: a younger protocol is further from a proven token, so
//                       its implied value is discounted; past maturity_days it is
//                       treated as fully mature.
//
// The dashboard/app.js recomputes this same formula for its detail view, so a
// change to a constant or an expression here must be mirrored there exactly.

export const BASE_MULTIPLE = 0.22;
export const GROWTH_WEIGHT = 0.4;
export const GROWTH_FLOOR = -40;
export const GROWTH_CAP = 80;
export const MATURITY_FLOOR = 0.65;
export const MATURITY_RANGE = 0.35;
export const MATURITY_DAYS = 1095;
export const UNKNOWN_AGE_DAYS = 365;    // treated as "listed today" when no date is recorded
export const MODEL_VERSION = 'radar-1';
export const EARLY_ROWS = 260;          // rows shown on the board by default
export const LIVE_ROWS = 24;            // token-bearing protocols in the live section

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function floor4(v: number): number {
  return Math.floor(v * 10000) / 10000;
}

/** Whole days between a listed date and the snapshot's as_of; unknown → UNKNOWN_AGE_DAYS. */
export function ageDays(listedAt: string | null, asOf: string): number {
  if (!listedAt) return UNKNOWN_AGE_DAYS;
  const listed = Date.parse(listedAt + 'T00:00:00Z');
  const ref = Date.parse(asOf + 'T00:00:00Z');
  const days = Math.floor((ref - listed) / MS_PER_DAY);
  return days < 0 ? 0 : days;
}

/** The growth percentage after clamping; null change (no record) reads as 0. */
export function growthPct(change7d: number | null): number {
  const raw = change7d == null ? 0 : change7d;
  return clamp(raw, GROWTH_FLOOR, GROWTH_CAP);
}

/** The growth multiplier: one plus the clamped percentage, weighted. */
export function growthMultiplier(change7d: number | null): number {
  return floor4(1 + (growthPct(change7d) / 100) * GROWTH_WEIGHT);
}

/** The maturity multiplier: ramps from MATURITY_FLOOR to 1 over MATURITY_DAYS. */
export function maturityMultiplier(age: number): number {
  if (age >= MATURITY_DAYS) return 1;
  return floor4(MATURITY_FLOOR + MATURITY_RANGE * (age / MATURITY_DAYS));
}

/** The implied value in whole dollars, a positive integer capped at 1e13. */
export function impliedValue(tvlUsd: number, growthMult: number, maturityMult: number): number {
  const v = tvlUsd * BASE_MULTIPLE * growthMult * maturityMult;
  const rounded = Math.round(v);
  const positive = rounded < 1 ? 1 : rounded;
  return Math.min(positive, 1e13);
}

/** The model fields computed for one protocol row. */
export interface ProtocolModel {
  age_days: number | null;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied_value_usd: number;
}

/** Compute the model fields for one protocol row. */
export function modelFor(protocol: {
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
}, asOf: string): ProtocolModel {
  const age = ageDays(protocol.listed_at, asOf);
  const g = growthMultiplier(protocol.change_7d);
  const m = maturityMultiplier(age);
  return {
    age_days: protocol.listed_at ? age : null,
    growth_pct: growthPct(protocol.change_7d),
    growth_multiplier: g,
    maturity_multiplier: m,
    implied_value_usd: impliedValue(protocol.tvl_usd, g, m),
  };
}
