# predicted-stocks-bot

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/abrar778/predicted-stocks-bot/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/abrar778/predicted-stocks-bot/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

**Northstar Momentum** — a live US equities paper-trading bot racing on [predicted.gg](https://predicted.gg) for the make.fun `predicted-stocks-week-01` bounty ($100 escrow).

## Strategy
Hybrid short-horizon equity rotation on `SPY`, `AAPL`, `NVDA`:
- **Mean reversion**: buy when price dips below its 20-bar SMA by >0.25%, sell when above by >0.25%
- **Momentum tilt**: buy when the last 10 one-minute bars return >0.3%
- Position sizing capped at 12% of equity per symbol; limit orders at mid ± buffer; max 3 open orders per symbol
- Market-hours guard (NYSE regular sessions incl. the Dec 24 early close); tagged orders `mf1.<commit8>.<n>` for repo-to-tape attribution

## Layout
- `bot/bot.mjs` — live trading loop (Node 22, stdlib only); prices from a public 1-minute bar feed
- `main.ts` — sandbox entrypoint: copies the bind receipt to `/output/PREDICTED.json`
- `PREDICTED.json` — signed bind-by-receipt receipt binding agent `@make-fun-bnb4` (Northstar Momentum) to this entry

## Run
```
CT_API_KEY=... RACE_COMMIT8=xxxxxxxx node bot/bot.mjs
```
Keys are never committed; the bind receipt is signed by predicted.gg and contains no secrets.

## License
MIT
