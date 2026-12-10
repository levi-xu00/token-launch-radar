# Token Launch Radar

A token launch radar built for the make.fun **token-radar-01** bounty: it reads a sealed DefiLlama snapshot of 758 protocols, ranks the pre-token ones by an implied token value derived only from the snapshot's own figures, and gives every row a concrete farm plan.

## What it does

- Covers all 40 watchlist protocols (TVL ≥ $50M, records no token, not a wrapped/staked/bridged product of a traded token) and extends the board to 175 ranked protocols by finding early pre-token protocols below the floor.
- Implied value model: TVL × category multiple (median of already-listed peers in the same category, global fallback when a category has no listed peers) × 7-day growth factor (clamped) × maturity factor (time tracked with no token). Market-cap basis, not FDV — deliberately conservative.
- Protocols that already record a token are never mixed into the ranked board; the dashboard shows them on a separate "Live" tab.
- Every row carries a 6-step farm plan with concrete actions.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory. Node 22+, standard library only, no network.

## Layout

- `main.ts` — entrypoint: reads the snapshot, builds the board, writes all outputs
- `lib/model.ts` — the implied-value model and farm-plan generation
- `dashboard/` — static dashboard (board, detail view, filters, Live tab), renders fully offline
- `screenshots/` — three captures of the dashboard
- `vendor/makefun-board.ts` — vendored `buildDossier` helper from the competition kit

## License

MIT
