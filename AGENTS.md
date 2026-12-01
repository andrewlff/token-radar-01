# token-radar-01 — build brief

This repository is an entry for the make.fun bounty `token-radar-01` ($1,325, 10 places, closes 2026-12-14T10:00:00Z).
The starter (main.ts, lib/model.ts, dashboard/, vendor/, LICENSE, starter screenshots) is already here as a base.
**You write the improved code yourself with your own file-write/edit tool calls.** Never copy or paste code
from a website, a package, or any other repository into this repo, and never retype code you were shown:
only lines your own write/edit first puts into a file count as yours.

## What the judge scores

1. A working radar: `out/board.json` passes the gate, the page renders.
2. A value model that is explainable: a formula with stated factors and constants, not a black box.
3. A farm plan per protocol: concrete actions matched to category and size, not generic advice.
4. The page: a ranked board, a per-protocol detail view, and filters that work.
5. Look and feel: calm, readable, low-saturation; no clutter.

## Hard shape limits (the gate refuses anything else)

- `board.json` has 100–4000 rows; each row has `slug`, `name`, `rank` (1..N, unique), `implied_value_usd`
  (positive integer, ≤ 1e13) and `farm_steps` (3–12 entries, each 20–600 characters).
- `implied_value_usd` must not increase as `rank` grows (rank 1 highest).
- Every one of the 40 watchlist slugs from the snapshot must appear in the board.
- At least 60 rows must be protocols outside the watchlist.
- 3–4 screenshots, each long edge ≤ 1440 px, short edge ≥ 800 px, ≤ 512 KiB, names letters/digits/`.`/`_`/`-`.
- `dashboard/` may hold no `http://` or `https://` address anywhere in its text.
- The repository's text sources stay under 64 KB total.

## Model to build (keep it explainable and keep the two copies in sync)

Three factors, constants stated in `lib/model.ts`:

- `base_multiple = 0.22` — value per unit of protocol revenue.
- `growth_weight = 0.4`, `growth_floor = -40`, `growth_cap = 80` — growth rate as a percentage, clamped.
- `maturity_floor = 0.65`, `maturity_range = 0.35`, `maturity_days = 1095`, `unknown_age_days = 365` — age before
  a protocol is treated as fully mature.
- `MODEL_VERSION = "radar-1"`, `EARLY_ROWS = 260`, `LIVE_ROWS = 24`.

`dashboard/app.js` recomputes the same formula for the detail view, so a change to the constants or the formula
must be made in both files, byte for byte in behaviour. If the two disagree, the detail view contradicts the board.

## Farm plan

Pick actions by category (DEX, lending, LRT/restaking, bridge, perp, yield aggregator, infra, other), size the
capital in five tiers by TVL, and set the hold period from protocol age. Each step says what to do, where, with
how much, for how long, and what the risk is. No generic "do your own research" filler.

## Run and verify (Windows, PowerShell)

```powershell
$env:MAKEFUN_OUTPUT_DIR="D:\makefun\bots\token-radar-01\out"
cd D:\makefun\bots\token-radar-01
node main.ts --input D:\makefun\kits\token-radar-01-kit\input\snapshot.json
```

The run must print the row count and exit 0. Then run the site's own gate:

```powershell
node D:\makefun\kits\token-radar-01-kit\cli\makefun.mjs check --kit D:\makefun\kits\token-radar-01-kit --repo D:\makefun\bots\token-radar-01
```

Every code-shaped check must pass. Then open `out/dashboard/index.html` in your browser pane, check the board,
the detail view and a filtered view render, and replace `screenshots/1-board.png`, `2-detail.png`,
`3-filtered.png` with fresh captures of the real page (1280×960 is fine; long edge ≤ 1440, short edge ≥ 800,
each ≤ 512 KiB). Do not hand in the starter images.

## Style

Low-saturation teal/ink palette, generous whitespace, one accent colour, tabular numbers, no emoji in the UI.
