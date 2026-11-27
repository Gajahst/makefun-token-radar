# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Gajahst/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Gajahst/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Tokenless Radar ranks every DeFi protocol that records no token by an implied value read from the market itself: TVL times the median market cap / TVL of its trading peers in the same category, adjusted for 7-day momentum and for how long it has run with no token. Each protocol gets a farm plan with a dollar cost and a time on every step, on its cheapest-gas chain.

How it works:

- `dashboard/model.js` is the whole value model and farm planner. `main.ts` runs that same file in Node to write `board.json`, and the page runs it again in the browser on the snapshot rows, so the board, the page and the screenshots come from one function.
- Peer multiples come only from the snapshot's own trading protocols (`mcap_usd / tvl_usd`, by category, shrunk toward the market-wide median). No protocol name is special-cased.
- Protocols whose token already trades are shown on their own tab, as the comparables, and are never ranked.
- An implied value is the model's claim, not a forecast that a token will launch.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json && open out/dashboard/index.html
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=vwx3w7nf&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
