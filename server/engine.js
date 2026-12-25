import { addDays } from './http.js';

const DUST = 1e-9;

// Providers publish split-adjusted closes, so quantities typed in at trade time are scaled onto today's share basis.
export function splitFactor(splits, afterDate) {
  let factor = 1;
  for (const split of splits) if (split.date > afterDate) factor *= split.ratio;
  return factor;
}

export const sortTrades = (trades) =>
  [...trades].sort((a, b) => (a.traded_at < b.traded_at ? -1 : a.traded_at > b.traded_at ? 1 : a.id - b.id));

// First date on which withdrawals exceed what was held, or null when the ledger is consistent.
export function findOverdraw(trades, splits = []) {
  let held = 0;
  for (const trade of sortTrades(trades)) {
    const quantity = trade.quantity * splitFactor(splits, trade.trade_date);
    held += trade.type === 'BUY' ? quantity : -quantity;
    if (held < -Math.max(DUST, quantity * 1e-9)) return trade.trade_date;
    if (Math.abs(held) < DUST) held = 0;
  }
  return null;
}

// Quantity held after everything traded up to the given moment, on the share basis of asOfDate.
export function quantityAt(trades, splits, tradedAt, asOfDate) {
  let held = 0;
  for (const trade of sortTrades(trades)) {
    if (trade.traded_at > tradedAt) break;
    const quantity = trade.quantity * splitFactor(splits, trade.trade_date);
    held += trade.type === 'BUY' ? quantity : -quantity;
  }
  return Math.abs(held) < DUST ? 0 : held / splitFactor(splits, asOfDate);
}

/**
 * One point per calendar day from the first trade to `to`.
 * prices: ascending [{ date, close, source }]; usdRate(date): USD value of one unit of the instrument's currency.
 * Average-cost method. pnl = value + withdrawn - invested, so realised and unrealised results are both included.
 */
export function buildPoints({ trades, prices, splits = [], usdRate = () => 1, to }) {
  const ordered = sortTrades(trades).sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : 0));
  if (!ordered.length) return [];

  const points = [];
  let quantity = 0;
  let cost = 0;
  let costUsd = 0;
  let invested = 0;
  let investedUsd = 0;
  let withdrawn = 0;
  let withdrawnUsd = 0;
  let tradePrice = 0;
  let market = null;
  let nextTrade = 0;
  let nextPrice = 0;
  const lastTrade = ordered[ordered.length - 1].trade_date;
  const end = to > lastTrade ? to : lastTrade;

  for (let date = ordered[0].trade_date; date <= end; date = addDays(date, 1)) {
    const rate = usdRate(date);
    for (; nextTrade < ordered.length && ordered[nextTrade].trade_date === date; nextTrade++) {
      const trade = ordered[nextTrade];
      const shares = trade.quantity * splitFactor(splits, trade.trade_date);
      tradePrice = trade.money / shares;
      if (trade.type === 'BUY') {
        const paid = trade.money + trade.fee;
        quantity += shares;
        cost += paid;
        costUsd += paid * rate;
        invested += paid;
        investedUsd += paid * rate;
      } else {
        const received = trade.money - trade.fee;
        const share = quantity > 0 ? Math.min(1, shares / quantity) : 1;
        quantity -= shares;
        cost -= cost * share;
        costUsd -= costUsd * share;
        withdrawn += received;
        withdrawnUsd += received * rate;
      }
      if (Math.abs(quantity) < Math.max(DUST, shares * 1e-9)) {
        quantity = 0;
        cost = 0;
        costUsd = 0;
      }
    }
    while (nextPrice < prices.length && prices[nextPrice].date <= date) market = prices[nextPrice++];

    // Until a first price is known (CSX has no public history) the holding is carried at the user's own trade price.
    const price = market ? market.close : tradePrice;
    const value = quantity * price;
    const valueUsd = value * rate;
    points.push({
      date,
      quantity,
      price,
      source: !market ? 'trade' : market.date === date ? market.source : 'carried',
      value,
      cost,
      invested,
      withdrawn,
      pnl: value + withdrawn - invested,
      valueUsd,
      costUsd,
      investedUsd,
      withdrawnUsd,
      pnlUsd: valueUsd + withdrawnUsd - investedUsd,
    });
  }
  return points;
}
