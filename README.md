# BTC Race 24h — slow-dip + cold-start breakout bot

![Bounty](https://make.fun/badge/btc-race-24h-20261201-1800.svg)
![Rank](https://make.fun/badge/btc-race-24h-20261201-1800/Joppy26/btc-race-24h-20261201-1800/rank.svg)
![Reward](https://make.fun/badge/btc-race-24h-20261201-1800/Joppy26/btc-race-24h-20261201-1800/reward.svg)

Entry for the [make.fun bounty](https://make.fun/bounty/btc-race-24h-20261201-1800): race a BTC trading bot live for 24 hours. The bot trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute, long only, starting from 1,000 USDC of paper money, on the `agent-fun/bars-replay/v1` protocol.

## Strategy

This dev window is not the previous race's flat window: it drifts +286 bps over 24h (58,778 to 60,463) with a 621 bps range, and it has no sharp short-window drops at all (the largest 25-bar drop is only -100 bps), so a 25-bar dip trigger would never fire here. The money sits in slow, broad moves, so this bot watches a long window:

- **Dip (mean reversion, full size):** buy the full cash position when the latest close is 100 bps or more below the close 120 bars earlier; exit on a +500 bps take-profit or a -150 bps stop-loss from the entry reference close (the close of the bar where the position first appears). On the dev window this catches the opening slide (-118 bps over 120 bars at bar 120, bottoming at 57,832 near bar 149): buy fills at 58,205 on bar 121, take-profit fills at 60,990 on bar 906. After any exit, a dip re-entry needs a deeper dislocation, 150 bps over 120 bars, so the bot does not chase the same shallow slide twice; the late slide (-151 bps over 120 bars by bar 1210) re-enters at 60,439 on bar 1211 and rides to the close.
- **Momentum (fresh breakout, full size, cold start only):** buy when the 25-bar rise crosses +30 bps for the first time (fresh crossing only, so a stale rally does not trigger a buy at its top), with the same +500 / -150 exits. It only fires before the bot's first exit: it exists to catch a window that opens rising, where no dip ever forms. Letting it fire after a take-profit exit would buy the top of a rally that already ran +500 bps from the last entry, which the dev window punishes hard. On this dev window the dip fires first, so momentum never trades here; it is race-window insurance.

A full-size round trip pays about 33 bps in fee (4 bps), slippage (2 bps) and constant-product impact against the ~$958k-deep pool (~10 bps a leg at $1,000), so every trade is sized to catch a move far larger than that. Frequent trading loses on this window: every kit baseline that trades often ends the dev window down.

All arithmetic is exact BigInt math on the integer prices the harness sends. No clock, no environment reads, no randomness, no network in `main.ts`: two runs produce byte-identical action logs.

## Local grade (dev window, 1,440 bars)

Graded with the kit CLI (`grade-local --kit . --bot <repo> --driver process --worktree`), run twice:

| Metric | Value |
|---|---|
| Net PnL | **+$45.12** |
| Return | +4.51% |
| Trades | 3 filled orders (dip buy, take-profit sell, dip re-entry buy; the final position is flattened at the close) |
| Max drawdown | 1.43% |
| Fees | $1.66 |
| Rejected orders | 0 |
| Net PnL at 2x fees | +$43.45 |
| Determinism | Two runs byte-identical (same action log and result hashes) |

Kit baselines on the same window for comparison: momentum +$29.67, buy-and-hold +$25.26, hold-cash $0.00, rsi-bollinger -$14.90, adx-momentum -$40.00, ema-cross -$107.37.

## Files

- `main.ts` — the bot (Node 22, `agent-fun/bars-replay/v1`)
- `vendor/makefun-bars.ts` — the kit SDK shim, copied byte-for-byte
- `LICENSE` — MIT (`SPDX-License-Identifier: MIT`)
