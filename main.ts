import { BPS, runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const history = new Map<string, bigint[]>();
const entry = new Map<string, bigint>();
const max_slippage_bps = 200;
let pending: string[] = [];
let temporary: string | undefined;
let trades = 0;

function select(state: BarsState, stopped: Set<string>) {
  const ranked = [];
  for (const [symbol, prices] of history) {
    if (prices.length < 2 || stopped.has(symbol)) continue;
    const last = prices.at(-1)!;
    const base = prices[Math.max(0, prices.length - 13)]!;
    if (!base || !last) continue;
    const weak = prices.length === 24 && last * 24n < prices.reduce((a,b) => a+b);
    // Keep fractional basis points exact across differently scaled symbols.
    const score = (last - base) * BPS - (weak ? 500n * base : 0n);
    ranked.push({symbol, score, base});
  }
  ranked.sort((a,b) => {
    const d = b.score * a.base - a.score * b.base;
    return d > 0n ? 1 : d < 0n ? -1 : 0;
  });
  if (!ranked.length || ranked[0]!.score <= 0n) return [];
  const keep = ranked.slice(0,5).filter(x =>
    state.positions.has(x.symbol) && x.symbol !== temporary && x.score > -100n * x.base);
  const fresh = ranked.filter(x => x.score > 0n && !state.positions.has(x.symbol));
  return [...keep, ...fresh].slice(0, Math.min(4, state.hello.caps.max_open_positions))
    .map(x => x.symbol);
}

function sell(symbol: string, qty: bigint): OrderInput {
  return {side:'sell', symbol, qty, max_slippage_bps};
}

function targetValue(state: BarsState) {
  return state.equity * BigInt(Math.min(2500, state.hello.caps.max_weight_bps)) / BPS;
}

function allocate(state: BarsState, targets: string[]): OrderInput[] {
  const target = targetValue(state);
  const minimum = BigInt(state.hello.fees.min_notional_quote_units);
  let slots = Math.min(4, state.hello.caps.max_open_positions) - state.positions.size;
  const needs = [];
  for (const symbol of targets) {
    const held = state.positions.get(symbol);
    if (!held && slots <= 0) continue;
    const gap = target - state.value(symbol, held?.qty ?? 0n);
    // Ignore small top-ups to avoid trading every fluctuation.
    if (gap < minimum || gap <= 0n || (held && gap < state.equity / 100n)) continue;
    if (!held) slots--;
    needs.push({symbol, gap});
  }
  const total = needs.reduce((sum, x) => sum + x.gap, 0n);
  return needs.slice(0, state.hello.caps.max_orders_per_bar).flatMap(({symbol,gap}) =>
    buy(state, symbol, total > state.cash ? gap * state.cash / total : gap));
}

function buy(state: BarsState, symbol: string, budget: bigint): OrderInput[] {
  const room = state.weightRoom(symbol);
  const amount = budget < room ? budget : room;
  if (amount <= 0n || amount < BigInt(state.hello.fees.min_notional_quote_units)) return [];
  return [{side:'buy', symbol, notional_quote_units:amount, max_slippage_bps}];
}

function activity(state: BarsState): OrderInput[] {
  const minimum = BigInt(state.hello.fees.min_notional_quote_units) * 2n;
  const size = state.equity / 1000n;
  const amount = size > minimum ? size : minimum;
  for (const [symbol, p] of state.positions) {
    const value = state.value(symbol, p.qty);
    if (value >= amount * 2n) {
      const qty = p.qty * amount / value;
      if (qty) return [sell(symbol, qty)];
    }
  }
  if (state.cash < amount || state.positions.size >= Math.min(4,state.hello.caps.max_open_positions)) return [];
  const candidate = [...history.keys()].find(s => !state.positions.has(s) && state.close(s));
  if (!candidate) return [];
  temporary = candidate;
  return buy(state, candidate, amount);
}

await runBars({
  onBatch(state, batch) {
    for (const {symbol} of state.hello.symbols) {
      const close = state.close(symbol);
      if (close === null) continue;
      const prices = history.get(symbol) ?? [];
      prices.push(close);
      if (prices.length > 24) prices.shift();
      history.set(symbol, prices);
      if (!state.positions.has(symbol)) entry.delete(symbol);
      else if (!entry.has(symbol)) entry.set(symbol, close);
    }
    if (state.warmingUp) return [];
    trades += batch.fills.filter(f => f.status === 'filled').length;
    if (temporary && !state.positions.has(temporary)) temporary = undefined;
    const live = batch.seq - state.warmupBars;
    const first = state.warmupBars ? 0 : 5;
    const rebalance = live >= first && (live - first) % 12 === 0;
    const stopped = new Set<string>();
    for (const [symbol, price] of entry) {
      if (state.close(symbol)! * 10n <= price * 9n || symbol === temporary) stopped.add(symbol);
    }
    if (rebalance) pending = select(state, stopped);
    const exits: OrderInput[] = [];
    for (const [symbol,p] of state.positions) {
      if (stopped.has(symbol) || (rebalance && !pending.includes(symbol))) {
        exits.push(sell(symbol,p.qty));
      } else if (rebalance) {
        const value = state.value(symbol,p.qty);
        const excess = value - targetValue(state);
        if (excess > 0n && excess >= BigInt(state.hello.fees.min_notional_quote_units)) {
          exits.push(sell(symbol, (p.qty * excess + value - 1n) / value));
        }
      }
    }
    const limit = state.hello.caps.max_orders_per_bar;
    pending = pending.filter(s => !stopped.has(s));
    if (exits.length) return exits.slice(0,limit);
    const orders = allocate(state, pending);
    pending = [];
    if (orders.length) return orders;
    return live >= 59 && trades < 8 ? activity(state) : [];
  },
});
