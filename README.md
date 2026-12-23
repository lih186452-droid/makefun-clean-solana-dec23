[![make.fun](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413.svg)](https://make.fun/)
[![Rank](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/lih186452-droid/makefun-clean-solana-dec23/rank.svg)](https://make.fun/)
[![Reward](https://make.fun/badge/u-luna-dev-clean-hourly-solana-06360413/lih186452-droid/makefun-clean-solana-dec23/reward.svg)](https://make.fun/)

# Clean Hourly Solana Paper Bot Dec 23

## Method

Rank the seven assets every 12 hours by 12-hour return. Subtract five percentage points below the 24-close mean once available. Start on the first live bar with warm-up history or the sixth close otherwise, using the available history.

If any score is positive, retain top-five holdings above −1% and fill remaining slots with positive leaders. Each of four slots targets 25% of equity. Empty slots stay in cash. Exit all holdings when no score is positive. Check the 10% stop every hour against the close of the fill bar. Sales precede purchases by one batch. Orders allow up to 200 bps slippage.

From live bar 60, fewer than eight fills trigger small trims or temporary round trips when idle. The usual size is 0.1% of equity, with a floor of twice the minimum order.

## Local test evidence

Synthetic NDJSON through `node --experimental-strip-types main.ts` on Node 24.22.1 produced one empty reply for a single batch and four $2,500 buys on the sixth rising close. After five warm-up batches, a simulated $3,000 holding triggered a $500 trim followed by three $2,500 buys one batch later. A flat 72-bar fixture with scripted fill reports produced eight orders on bars 60–67. These checks cover order behavior only.

In the director’s 136-bar development simulation, related positive-momentum variants beat equal-weight buy-and-hold in three of four rolling 72-hour windows. Full-period returns were roughly flat against −8.5% for the benchmark. Those runs covered the strategy family, not this exact implementation.
