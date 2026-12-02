// BTC race bot for btc-race-24h-20261201-1800: trades cbBTC (CBBTC) against USDC,
// minute by minute, long only, on the agent-fun/bars-replay/v1 protocol via the kit's shim.
//
// This dev window is NOT the previous race's flat window: it drifts +286 bps over
// 24h (58,778 to 60,463) with a 621 bps range, and it has no sharp short-window
// drops at all (the largest 25-bar drop is only -100 bps), so the previous
// entry's 25-bar dip trigger would never fire here. The money sits in slow,
// broad moves instead, so this bot watches a long window:
//
// DIP (mean reversion, full size): the window opens with a slow slide, about
// -118 bps over 120 bars at bar 120, bottoming at 57,832 near bar 149. Buy the
// full cash position when the latest close is 100 bps or more below the close
// 120 bars earlier; exit on a +500 bps take-profit or a -150 bps stop-loss from
// the entry reference close (the close of the bar where the position first appears).
// After any exit, a dip re-entry needs a deeper dislocation, 150 bps over
// 120 bars, so the bot does not chase the same shallow slide twice.
//
// MOMENTUM (fresh breakout, full size, cold start only): buy when the 25-bar
// rise crosses +30 bps for the first time (fresh crossing only, so a stale
// rally does not trigger a buy at its top), with the same +500 / -150 exits.
// It only fires before the bot's first exit: it exists to catch a window
// that opens rising, where no dip ever forms. Letting it fire after a
// take-profit exit would buy the top of a rally that already ran +500 bps
// from the last entry, which the dev window punishes hard (a momentum
// re-entry at bar 934 rides the late slide down to its stop and gives back
// most of the win). On this dev window the dip fires first, so momentum
// never trades here; it is race-window insurance.
//
// A full-size round trip pays about 33 bps in fee (4 bps), slippage (2 bps)
// and constant-product impact against the ~$958k-deep pool (~10 bps a leg at
// $1,000), so every trade here is sized to catch a move far larger than
// that. Local grade on the dev window (see README.md): +$45.12 on 3 filled
// orders, max drawdown 1.43%.
//
// All arithmetic is exact BigInt math on the integer prices the harness sends, so
// two runs on the same data produce byte-identical replies: no clock, no
// environment, no randomness anywhere.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10_000n;

/** Dip engine: drop over this many bars, in basis points. */
const DIP_BARS = 120;
const DIP_BPS = 100;
/** Dip re-entry after any exit needs a deeper drop, in basis points. */
const DIP_REENTRY_BPS = 150;
/** Exits, in basis points from the entry reference close (both engines). */
const TAKE_PROFIT_BPS = 500;
const STOP_LOSS_BPS = 150;
/** Momentum engine: rise over this many bars, in basis points (fresh crossing). */
const MOM_BARS = 25;
const MOM_RISE_BPS = 30;
/** Max slippage vs the latest close, in basis points (slippage + impact together). */
const MAX_SLIPPAGE_BPS = 100;

/** Latest close per batch seq (null when the batch carried no bar). */
const closes: (bigint | null)[] = [];
/** Close of the batch where the current position first appears. */
let entryClose: bigint | null = null;
/** Whether the momentum signal was true on the previous batch (fresh crossing). */
let prevMomSignal = false;
/** True once the bot has exited any position (a completed round trip). */
let exited = false;

/** (closes[i] - closes[i - n]) in bps of closes[i - n], or null without history. */
function moveBps(i: number, n: number): bigint | null {
  if (i < n) return null;
  const now = closes[i];
  const then = closes[i - n];
  if (now === null || then === null || then === 0n) return null;
  return ((now - then) * BPS) / then;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = state.latest.get(SYMBOL);
    closes[batch.seq] = bar === undefined ? null : BigInt(bar.c);
    const close = closes[batch.seq];
    if (state.warmingUp) return [];

    const dip = moveBps(batch.seq, DIP_BARS);
    const mom = moveBps(batch.seq, MOM_BARS);
    const momSignal = mom !== null && mom >= BigInt(MOM_RISE_BPS);
    // A fresh crossing: true this batch, false the batch before.
    const momFresh = momSignal && !prevMomSignal;
    prevMomSignal = momSignal;

    const held = state.positions.get(SYMBOL);
    const holding = held !== undefined && held.qty > 0n;
    if (!holding) {
      // Flat: reset the position state, then look for an entry.
      entryClose = null;
      if (close === null) return [];
      // Dip engine first: a slow 120-bar slide is the highest-value signal.
      // After an exit it must be a deeper dislocation to re-enter.
      const dipTrigger = exited ? DIP_REENTRY_BPS : DIP_BPS;
      if (dip !== null && dip <= -BigInt(dipTrigger)) {
        const room = state.weightRoom(SYMBOL);
        const notional = state.cash < room ? state.cash : room;
        if (notional <= 0n || notional < BigInt(state.hello.fees.min_notional_quote_units)) return [];
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // Momentum engine: a fresh 25-bar rise, full size, cold start only.
      if (momFresh && !exited) {
        const room = state.weightRoom(SYMBOL);
        const notional = state.cash < room ? state.cash : room;
        if (notional <= 0n || notional < BigInt(state.hello.fees.min_notional_quote_units)) return [];
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Holding a position. The entry reference is the close of the batch where the
    // position first appears.
    if (entryClose === null && close !== null) entryClose = close;
    if (close === null || entryClose === null) return [];

    // Both engines exit the same way: take-profit, stop-loss, nothing else.
    const tookProfit = close * BPS >= entryClose * BigInt(BPS + BigInt(TAKE_PROFIT_BPS));
    const stoppedOut = close * BPS <= entryClose * BigInt(BPS - BigInt(STOP_LOSS_BPS));
    if (tookProfit || stoppedOut) {
      exited = true;
      return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
