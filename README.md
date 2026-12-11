# Token Launch Radar

A token launch radar built for the make.fun **token-radar-01** bounty: it reads a sealed DefiLlama snapshot of 758 protocols, ranks the pre-token ones by expected value (curve value × 12-month launch odds) derived only from the snapshot's own figures, and gives every row a concrete, costed farm plan.

## What it does

- **758 reconciliation, evidence first.** Every protocol lands in exactly one class: 416 record a token (128 priced + 15 zero market cap + 273 unpriced), 198 are ranked on the board (40 house watchlist + 20 parent-unverified + 135 early + 3 name-derivative, the flagged rows disclosed rather than hidden), 144 are excluded by the watchlist rules. The dashboard cover prints the full accounting.
- **Curve value**: log(market cap) regressed on log(TVL) over the 128 priced peers, Huber robust fit. Holdout (stratified 80/20, fixed seed) median |log error| 1.3449 (×/÷3.84). Category intercept offsets were tested and dropped — no holdout improvement. Market-cap basis, not FDV — deliberately conservative.
- **Odds12**: cross-sectional logistic regression (log TVL, age, clamped 7-day change, category, first chain; labels follow the snapshot's own token definition, 416/758). The 12-month figure is an age-gradient approximation, [P(a+365) − P(a)] / [1 − P(a)] — not a longitudinal backtest, and the dashboard says so. Holdout AUC 0.7865, Brier 0.1881 (null 0.2475).
- **Rank intervals**: bootstrap B=200 (fixed seed) — peers and protocols resampled, both models refit, every row rescored and reranked; each row carries its 10–90 percentile rank interval.
- **Costed farm verdict** per row: capital tier, hold days, gas by first chain, active minutes from the plan's steps. Scenario assumptions stated on the dashboard: assumed pool 5% of the *curve value* (never the odds-weighted value, or odds count twice), competing farm capital 1% of TVL, pro-rata share, T-bill hurdle 4.36% (U.S. Treasury Daily Treasury Par Yield Curve Rates, 3 Mo, 2026-12-10). FARM = EV > 0 and ≥ $5/hr; MARGINAL = EV > 0 below that; SKIP = EV ≤ 0. Current board: 80 / 33 / 85. Sensitivity at 2.5% / 10% pool is in every row. No row is claimed to run a points program.
- Protocols that already record a token are never mixed into the ranked board; the dashboard shows them on a separate "Live" tab.
- Deterministic: fixed seeds throughout, two runs produce byte-identical board.json / data.js / dossier.json.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory. Node 22+, standard library only, no network.

## Layout

- `main.ts` — entrypoint: reads the snapshot, builds the board, writes all outputs
- `lib/model2.ts` — radar-3: reconciliation, size curve, odds model, bootstrap intervals, costed verdict
- `lib/stats.ts` — deterministic PRNG, Huber and logistic regression, AUC/Brier
- `lib/model.ts` — radar-2 assets radar-3 reuses: snapshot parsing, farm-plan generation, capital/hold/gas tiers
- `dashboard/` — static dashboard (evidence cover, board, detail view, filters, Live tab), renders fully offline
- `screenshots/` — three captures: evidence cover, a detail view, a filtered view
- `vendor/makefun-board.ts` — vendored `buildDossier` helper from the competition kit

## License

MIT
