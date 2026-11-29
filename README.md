# Token Radar — crypto airdrop radar

[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/appoint233/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/appoint233/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

A program that builds a web dashboard tracking pre-token crypto protocols worth farming next, ranked by implied value — with a concrete farm plan for each one. It reads a frozen snapshot of the protocol universe and scores every protocol from the snapshot's own figures, so running it on a fresh snapshot finds future airdrops early.

## How it works

`main.ts` (Node 22, standard library only) reads `input/snapshot.json` and writes to the output directory:

- `board.json` — 226 ranked rows (the 40 watchlist protocols plus the 186 best early pre-token protocols below the TVL floor), each with an implied value in USD and a 6-step farm plan with costs and time.
- `data.js` — the same board for the dashboard, with the full model so the page can recompute every row's implied value exactly.
- `dashboard/` — the interactive radar: sortable board, search, category / chain / watchlist filters, a detail drawer per protocol (model inputs, multipliers, exact recompute check, full farm plan), a model sandbox for live re-ranking, three SVG charts, and a compare view.
- `screenshots/` — four 1440×900 renders of the dashboard.
- `dossier.json` — the submission dossier built with `vendor/makefun-board.ts`.

## The value model

No hardcoded protocol names. For each pre-token protocol:

- **Category multiple** — the median market-cap/TVL ratio of the live-token protocols in its category (clamped 0.05–1.0; categories with too few live protocols use the global median).
- **Growth** — 7-day TVL change clamped to −60%…+120%, weighted ×0.5.
- **Maturity** — 0.6 + min(age, 1095 days)/1095 × 0.4; unknown age counts as 365 days.
- **Chain diversification** — 1 + min(chains, 5) × 0.02.

Implied value = TVL × category multiple × growth × maturity × chain, rounded, minimum $1. Live-token protocols are kept apart in their own tab with market values only.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Run it twice into two directories and the outputs are byte-identical (`diff -r` clean).

## Files

- `main.ts` — the program (entry point)
- `lib/model.ts` — the scoring model and board builder
- `vendor/makefun-board.ts` — the dossier builder (the kit's library, byte for byte)
- `dashboard/` — `index.html`, `app.css`, `app.js`, `charts.js` (no network, no framework)
- `screenshots/` — `1-board.png`, `2-detail.png`, `3-filtered.png`, `4-overview.png`

---

Built for the [token-radar-01 bounty](https://make.fun/bounty/token-radar-01?ref=tsh251v2) on make.fun.
