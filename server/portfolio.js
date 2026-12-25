import crypto from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createProgress, track } from '../shared/progress.js';
import { addDays, badRequest, breathe, dateIn, HttpError, integer, isoDate, longDate, notFound, oneOf, pool, positive, text, withProgress } from './http.js';
import { buildPoints, findOverdraw, quantityAt } from './engine.js';
import { seriesOf } from './market/index.js';
import { PLATFORMS } from './market/seeds.js';

const PLATFORM_IDS = Object.keys(PLATFORMS);
const INTRADAY_DAYS = 14;
// Currencies the whole portfolio can be shown in, and currencies a purchase can be paid in besides that of the investment.
const VIEW_CURRENCIES = ['USD', 'KHR', 'JPY'];
const PAY_CURRENCIES = ['JPY'];
const KEEP_FINISHED_JOBS = 120_000;
const RANGES = { '1W': 7, '1M': 31, '3M': 92, '6M': 183, '1Y': 366, ALL: null };

export function createPortfolio({ db, market, config, log = console }) {
  const today = () => dateIn(config.timezone);

  const instrumentById = (id) => {
    const row = db.get('SELECT * FROM instruments WHERE id = ?', integer(id, 'Instrument'));
    if (!row) throw notFound('That investment is not in the list');
    return row;
  };
  const tradesOf = (userId, instrumentId) =>
    db.all('SELECT * FROM transactions WHERE user_id = ? AND instrument_id = ? ORDER BY traded_at, id', userId, instrumentId);
  const heldInstruments = (userId) =>
    db.all('SELECT * FROM instruments WHERE id IN (SELECT DISTINCT instrument_id FROM transactions WHERE user_id = ?)', userId);

  /**
   * Every point of every holding in another currency than the dollar. Money is converted with the rate of the day it
   * moved and value with the rate of each day, so a change of the exchange rate counts as profit or loss, as it does for
   * someone who saves in that currency. Kept until the points are calculated again.
   */
  const views = new Map();
  function pointsIn(currency, userId) {
    if (!views.has(userId)) views.set(userId, new Map());
    const mine = views.get(userId);
    if (!mine.has(currency)) {
      const target = market.fx.lookup(currency);
      const byInstrument = new Map();
      for (const instrument of heldInstruments(userId)) {
        const usdRate = market.fx.lookup(instrument.currency);
        if (!usdRate) continue;
        const rate = instrument.currency === currency ? () => 1 : (date) => usdRate(date) / target(date);
        byInstrument.set(instrument.id, {
          platform: instrument.platform,
          points: buildPoints({ trades: tradesOf(userId, instrument.id), prices: market.priceSeries(instrument, userId), splits: market.splitsOf(instrument), usdRate: rate, to: today() }),
        });
      }
      mine.set(currency, byInstrument);
    }
    return mine.get(currency);
  }

  // The currency to answer in: the wanted one, or dollars while its rate is not known yet.
  async function viewCurrency(req) {
    const currency = oneOf(req.query.currency ?? 'USD', 'Currency', VIEW_CURRENCIES);
    if (currency === 'USD') return currency;
    const first = db.get('SELECT MIN(trade_date) AS date FROM transactions WHERE user_id = ?', req.user.id)?.date;
    const known = market.fx.perUsd(currency);
    await market.fx.cover(currency, first || addDays(today(), -7));
    if (!known) views.delete(req.user.id);
    return market.fx.lookup(currency) ? currency : 'USD';
  }

  /**
   * Stores one profit-and-loss point per holding per day. The full history is recalculated every time and only rows
   * that differ are written, so late prices, splits or corrected exchange rates repair older points by themselves.
   */
  function rebuild(userId, { changedId = null } = {}) {
    views.delete(userId);
    const end = today();
    const stamp = new Date().toISOString();
    db.tx(() => {
      if (changedId) db.run('DELETE FROM pnl_intraday WHERE user_id = ?', userId);
      if (changedId) db.run('DELETE FROM pnl_points WHERE user_id = ? AND instrument_id = ?', userId, changedId);
      for (const instrument of heldInstruments(userId)) {
        const usdRate = market.fx.lookup(instrument.currency);
        if (!usdRate) {
          log.warn(`No exchange rate for ${instrument.currency} yet, skipping ${instrument.symbol}`);
          continue;
        }
        const points = buildPoints({
          trades: tradesOf(userId, instrument.id),
          prices: market.priceSeries(instrument, userId),
          splits: market.splitsOf(instrument),
          usdRate,
          to: end,
        });
        const stored = new Map(
          db.all('SELECT date, quantity, price, price_source, invested_usd, pnl_usd FROM pnl_points WHERE user_id = ? AND instrument_id = ?', userId, instrument.id).map((row) => [row.date, row]),
        );
        for (const p of points) {
          const old = stored.get(p.date);
          if (old && old.quantity === p.quantity && old.price === p.price && old.price_source === p.source && old.invested_usd === p.investedUsd && old.pnl_usd === p.pnlUsd) continue;
          db.run(
            `INSERT OR REPLACE INTO pnl_points (user_id, instrument_id, date, quantity, price, price_source, value, cost, invested, withdrawn, pnl,
               value_usd, cost_usd, invested_usd, withdrawn_usd, pnl_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            userId, instrument.id, p.date, p.quantity, p.price, p.source, p.value, p.cost, p.invested, p.withdrawn, p.pnl,
            p.valueUsd, p.costUsd, p.investedUsd, p.withdrawnUsd, p.pnlUsd,
          );
        }
        const last = points[points.length - 1];
        db.run(
          'INSERT OR REPLACE INTO pnl_intraday (user_id, ts, instrument_id, value_usd, invested_usd, withdrawn_usd, pnl_usd) VALUES (?, ?, ?, ?, ?, ?, ?)',
          userId, stamp, instrument.id, last.valueUsd, last.investedUsd, last.withdrawnUsd, last.pnlUsd,
        );
      }
      db.run('DELETE FROM pnl_intraday WHERE user_id = ? AND ts < ?', userId, new Date(Date.now() - INTRADAY_DAYS * 86_400_000).toISOString());
    });
  }

  // One full pass: collect prices for everything anyone holds, then store a new point for every holding.
  // Callers arriving during a pass join it. Labels never name an investment, because it may belong to another user.
  let running = null;
  let latest = null;
  const watchers = new Set();
  function refreshAll({ csx = true, onProgress } = {}) {
    if (onProgress) {
      watchers.add(onProgress);
      if (running && latest) onProgress(latest);
    }
    running ??= collectAll(csx, (progress) => {
      latest = progress;
      watchers.forEach((watcher) => watcher(progress));
    }).finally(() => {
      running = null;
      latest = null;
      watchers.clear();
    });
    return running;
  }

  async function collectAll(csx, onProgress) {
    const held = db.all(
      `SELECT i.*, MIN(t.trade_date) AS first_date FROM instruments i JOIN transactions t ON t.instrument_id = i.id GROUP BY i.id`,
    );
    const firstByCurrency = new Map([['KHR', addDays(today(), -7)], ['JPY', addDays(today(), -7)]]);
    const bySeries = new Map();
    for (const row of held) {
      const known = firstByCurrency.get(row.currency);
      if (!known || row.first_date < known) firstByCurrency.set(row.currency, row.first_date);
      const series = seriesOf(row);
      if (!bySeries.has(series) || row.first_date < bySeries.get(series).first_date) bySeries.set(series, row);
    }
    const [csxDone, ratesDone, pricesDone, profitDone] = createProgress(
      [
        { label: 'Collecting Cambodia CSX prices' },
        { label: 'Collecting exchange rates', weight: firstByCurrency.size },
        { label: 'Collecting stock, fund and coin prices', weight: Math.max(1, bySeries.size) },
        { label: 'Calculating profit and loss' },
      ],
      onProgress,
    );

    if (csx) await market.refreshCsx();
    csxDone(1);
    let rates = 0;
    for (const [currency, from] of firstByCurrency) {
      await market.fx.ensure(currency, from, (fraction, label) => ratesDone((rates + fraction) / firstByCurrency.size, label));
      rates += 1;
      ratesDone(rates / firstByCurrency.size);
    }
    let prices = 0;
    await pool(bySeries.values(), 4, async (row) => {
      await market.refreshInstrument(row, row.first_date);
      prices += 1;
      pricesDone(prices / bySeries.size, `Collecting stock, fund and coin prices, ${prices} of ${bySeries.size}`);
    });
    pricesDone(1);
    const users = db.all('SELECT DISTINCT user_id FROM transactions');
    for (const [index, { user_id: userId }] of users.entries()) {
      await breathe();
      rebuild(userId);
      profitDone((index + 1) / users.length);
    }
    profitDone(1);
  }
  function readTiming(body) {
    const date = isoDate(body.date);
    if (typeof body.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(body.time)) throw badRequest('Time must look like 14:30:05');
    const at = Date.parse(body.at);
    if (!Number.isFinite(at) || Math.abs(at - Date.parse(`${date}T${body.time.slice(0, 5)}:00Z`)) > 15 * 3_600_000) throw badRequest('Date and time do not match');
    if (at > Date.now() + 5 * 60_000) throw badRequest('The date is in the future');
    return { date, time: body.time, at };
  }

  async function readTrade(userId, body, existing = null) {
    const instrument = instrumentById(existing?.instrument_id ?? body.instrumentId);
    const type = oneOf(body.type, 'Type', ['BUY', 'WITHDRAW']);
    const timing = readTiming(body);
    const given = (value) => value !== undefined && value !== null && value !== '';
    let quantity = given(body.quantity) ? positive(body.quantity, 'Quantity') : null;
    let money = given(body.money) ? positive(body.money, 'Money') : null;
    const feePercent = given(body.feePercent) ? positive(body.feePercent, 'Fee', { zero: true }) : null;
    if (feePercent > 100) throw badRequest('The fee must be at most 100%');
    let fee = given(body.fee) ? positive(body.fee, 'Fee', { zero: true }) : 0;
    const note = text(body.note, 'Note', { min: 0, max: 200 });
    if (quantity === null && money === null) throw badRequest('Enter the quantity, the money, or both');

    const paidIn = given(body.paidIn) && body.paidIn !== instrument.currency ? oneOf(body.paidIn, 'Currency', PAY_CURRENCIES) : null;
    const unit = paidIn ? await unitsPer(paidIn, instrument.currency, timing.date) : 1;
    let paidMoney = null;
    let paidFee = null;
    if (paidIn) {
      paidMoney = money;
      paidFee = fee;
      if (money !== null) money *= unit;
      fee *= unit;
    }

    if (quantity === null || money === null) {
      const quote = await market.priceOn(instrument, { ...timing, userId });
      if (!quote) {
        throw new HttpError(422, 'PRICE_UNAVAILABLE', `No price is available for ${instrument.symbol} on ${timing.date}. Enter both the quantity and the money.`);
      }
      if (money === null) money = quantity * quote.price;
      else {
        quantity = money / quote.price;
        // Japanese funds are sold in whole units.
        if (instrument.price_units > 1) quantity = Math.max(1, Math.round(quantity));
        if (type === 'WITHDRAW') {
          // Money is rounded to cents, so a full withdrawal by amount can miss the exact holding by a fraction.
          const held = quantityAt(tradesOf(userId, instrument.id).filter((t) => t.id !== existing?.id), market.splitsOf(instrument), new Date(timing.at).toISOString(), timing.date);
          if (held > 0 && Math.abs(quantity - held) / held < 0.0005) quantity = held;
        }
      }
    }
    if (feePercent !== null) fee = (money * feePercent) / 100;
    if (type === 'WITHDRAW' && fee > money) throw badRequest('The fee is larger than the money withdrawn');
    if (paidIn) {
      paidMoney ??= Math.round(money / unit);
      if (feePercent !== null) paidFee = fee / unit;
    }
    return { instrument, type, ...timing, quantity, money, fee, feePercent, note, paidIn, paidMoney, paidFee };
  }

  // How much of `currency` one unit of `paid` was worth on that day.
  async function unitsPer(paid, currency, date) {
    await Promise.all([market.fx.cover(paid, date), market.fx.cover(currency, date)]);
    const [from, to] = [market.fx.lookup(paid), market.fx.lookup(currency)];
    if (!from || !to) throw new HttpError(503, 'FX_UNAVAILABLE', `The ${paid} exchange rate could not be collected. Try again in a minute.`);
    return from(date) / to(date);
  }

  function assertLedger(userId, instrument, trades) {
    const date = findOverdraw(trades, market.splitsOf(instrument));
    if (date) throw new HttpError(422, 'NOT_ENOUGH_HELD', `This would withdraw more ${instrument.symbol} than you held on ${date}.`);
  }

  // Everything a saved transaction needs before profit can be calculated, reported step by step.
  async function prepareTrade(userId, body, existing, onProgress) {
    const { symbol, currency } = instrumentById(existing?.instrument_id ?? body.instrumentId);
    const [lookedUp, history, rates, calculated] = createProgress(
      [
        { label: `Checking the ${symbol} price` },
        { label: `Collecting ${symbol} daily prices`, weight: 3 },
        { label: `Collecting the ${currency} exchange rate`, weight: currency === 'USD' ? 0 : 3 },
        { label: 'Calculating profit and loss for every day' },
      ],
      onProgress,
    );
    const trade = await readTrade(userId, body, existing);
    lookedUp(1);
    await collectFor(trade.instrument, trade.date, history, rates);
    if (!market.fx.lookup(currency)) {
      throw new HttpError(503, 'FX_UNAVAILABLE', `The ${currency} exchange rate could not be collected. Try again in a minute.`);
    }
    await breathe();
    return { trade, calculated };
  }

  async function collectFor(instrument, date, history, rates) {
    history(0, `Collecting ${instrument.symbol} daily prices since ${longDate(date)}`);
    await Promise.all([
      market.ensureHistory(instrument, date).then(() => history(1)),
      market.fx.ensure(instrument.currency, date, rates).then(() => rates(1)),
    ]);
  }

  const firstDate = (trades) => trades.reduce((first, trade) => (trade.trade_date < first ? trade.trade_date : first), trades[0].trade_date);

  // Only what must be right before saving; prices and profit since the purchase follow in the background.
  async function checkTrade(userId, body, existing, onProgress) {
    const instrument = instrumentById(existing?.instrument_id ?? body.instrumentId);
    const [checked] = createProgress([{ label: `Checking the ${instrument.symbol} price` }, { label: 'Saving', weight: 0 }], onProgress);
    const trade = await readTrade(userId, body, existing);
    const trades = tradesOf(userId, instrument.id);
    // Share splits decide how much was held, so they have to be known before a withdrawal or a change is accepted.
    if (trades.length && (existing || trade.type === 'WITHDRAW')) await market.ensureHistory(instrument, firstDate(trades));
    checked(1);
    return { trade, calculated: () => {} };
  }

  // Background calculations: one per holding, kept for a while after they end so every open tab can notice.
  const jobs = new Map();
  const queues = new Map();
  const jobView = ({ id, instrumentId, symbol, platform, state, percent, label, message }) => ({ id, instrumentId, symbol, platform, state, percent, label, message });

  function calculateLater(userId, instrument) {
    if (!jobs.has(userId)) jobs.set(userId, new Map());
    const mine = jobs.get(userId);
    const current = mine.get(instrument.id);
    if (current?.state === 'running') {
      current.again = true;
      return current;
    }
    const job = { id: crypto.randomUUID(), instrumentId: instrument.id, symbol: instrument.symbol, platform: instrument.platform, state: 'running', percent: 0, label: `Preparing the ${instrument.symbol} calculation`, message: null };
    mine.set(instrument.id, job);
    const queue = (queues.get(userId) || Promise.resolve()).then(() => calculate(userId, instrument, job));
    queues.set(userId, queue);
    queue.then(() => {
      if (queues.get(userId) === queue) queues.delete(userId);
      setTimeout(() => {
        if (mine.get(instrument.id) === job) mine.delete(instrument.id);
        if (!mine.size && jobs.get(userId) === mine) jobs.delete(userId);
      }, KEEP_FINISHED_JOBS).unref();
    });
    return job;
  }

  async function calculate(userId, instrument, job) {
    try {
      do {
        job.again = false;
        job.message = null;
        const trades = tradesOf(userId, instrument.id);
        if (!trades.length) break;
        const from = firstDate(trades);
        const [history, rates, calculated] = createProgress(
          [
            { label: `Collecting ${instrument.symbol} daily prices`, weight: 3 },
            { label: `Collecting the ${instrument.currency} exchange rate`, weight: instrument.currency === 'USD' ? 0 : 3 },
            { label: `Calculating ${instrument.symbol} profit and loss from ${longDate(from)} to today` },
          ],
          (progress) => Object.assign(job, progress),
        );
        await collectFor(instrument, from, history, rates);
        await breathe();
        rebuild(userId, { changedId: instrument.id });
        calculated(1);
        if (!market.fx.lookup(instrument.currency)) job.message = `The ${instrument.currency} exchange rate could not be collected.`;
        else if (!market.hasHistory(instrument, from)) job.message = `${instrument.symbol} prices could not be collected.`;
      } while (job.again);
      job.state = job.message ? 'failed' : 'done';
      if (job.message) job.message += ' Your entry is saved, and this is tried again automatically every few minutes.';
    } catch (error) {
      log.error(error);
      Object.assign(job, { state: 'failed', message: `The ${instrument.symbol} calculation stopped. Your entry is saved, and this is tried again automatically every few minutes.` });
    }
  }
  const tradeView = (row) => ({
    id: row.id,
    instrumentId: row.instrument_id,
    platform: row.platform,
    symbol: row.symbol,
    name: row.name,
    currency: row.currency,
    priceUnits: row.price_units,
    type: row.type,
    date: row.trade_date,
    time: row.trade_time,
    at: row.traded_at,
    quantity: row.quantity,
    money: row.money,
    fee: row.fee,
    feePercent: row.fee_percent,
    paidCurrency: row.paid_currency,
    paidMoney: row.paid_money,
    paidFee: row.paid_fee,
    price: row.money / row.quantity,
    note: row.note,
    createdAt: row.created_at,
  });

  const latestPoints = (userId) =>
    db.all(
      `SELECT i.*, p.*, q.updated_at,
         COALESCE(q.as_of, (SELECT MAX(date) FROM user_prices u WHERE u.user_id = p.user_id AND u.instrument_id = p.instrument_id)) AS as_of,
         (SELECT MIN(trade_date) FROM transactions t WHERE t.user_id = p.user_id AND t.instrument_id = p.instrument_id) AS first_date,
         (SELECT pnl_usd FROM pnl_points y WHERE y.user_id = p.user_id AND y.instrument_id = p.instrument_id AND y.date < p.date ORDER BY y.date DESC LIMIT 1) AS previous_pnl_usd
       FROM pnl_points p
       JOIN instruments i ON i.id = p.instrument_id
       LEFT JOIN quotes q ON q.series = i.provider || ':' || i.provider_symbol
       WHERE p.user_id = ? AND p.date = (SELECT MAX(date) FROM pnl_points m WHERE m.user_id = p.user_id AND m.instrument_id = p.instrument_id)
       ORDER BY p.value_usd DESC, i.symbol`,
      userId,
    );

  // Fields ending in Usd keep that name for older clients; they are in the currency given by `currency`.
  function summary(userId, currency = 'USD') {
    const holdings = latestPoints(userId).map((row) => ({
      instrumentId: row.instrument_id,
      platform: row.platform,
      symbol: row.symbol,
      name: row.name,
      type: row.type,
      exchange: row.exchange,
      currency: row.currency,
      quantity: row.quantity,
      price: row.price,
      priceUnits: row.price_units,
      priceSource: row.price_source,
      priceAsOf: row.as_of,
      averageCost: row.quantity > 0 ? row.cost / row.quantity : 0,
      value: row.value,
      invested: row.invested,
      withdrawn: row.withdrawn,
      pnl: row.pnl,
      valueUsd: row.value_usd,
      costUsd: row.cost_usd,
      investedUsd: row.invested_usd,
      withdrawnUsd: row.withdrawn_usd,
      pnlUsd: row.pnl_usd,
      dayChangeUsd: row.pnl_usd - (row.previous_pnl_usd ?? 0),
      firstDate: row.first_date,
    }));
    if (currency !== 'USD') {
      const view = pointsIn(currency, userId);
      for (const row of holdings) {
        const points = view.get(row.instrumentId)?.points || [];
        const [previous, last] = [points[points.length - 2], points[points.length - 1]];
        if (last) Object.assign(row, { valueUsd: last.valueUsd, costUsd: last.costUsd, investedUsd: last.investedUsd, withdrawnUsd: last.withdrawnUsd, pnlUsd: last.pnlUsd, dayChangeUsd: last.pnlUsd - (previous?.pnlUsd ?? 0) });
      }
    }
    const total = (rows) => ({
      valueUsd: 0, investedUsd: 0, withdrawnUsd: 0, pnlUsd: 0, dayChangeUsd: 0,
      ...Object.fromEntries(['valueUsd', 'investedUsd', 'withdrawnUsd', 'pnlUsd', 'dayChangeUsd'].map((key) => [key, rows.reduce((sum, row) => sum + row[key], 0)])),
    });
    return {
      totals: total(holdings),
      platforms: PLATFORM_IDS.map((id) => {
        const rows = holdings.filter((row) => row.platform === id);
        return { id, name: PLATFORMS[id].name, holdings: rows.filter((row) => row.quantity > 0).length, ...total(rows) };
      }),
      holdings,
      currency,
      currencies: VIEW_CURRENCIES.filter((item) => item === 'USD' || market.fx.perUsd(item)),
      khrPerUsd: market.fx.perUsd('KHR'),
      refreshMinutes: config.refreshMinutes,
      updatedAt: db.get('SELECT MAX(ts) AS ts FROM pnl_intraday WHERE user_id = ?', userId)?.ts ?? null,
    };
  }

  function history(userId, scope, range, currency = 'USD') {
    let filter = '';
    const params = [userId];
    const [kind, id] = String(scope || 'all').split(':');
    if (kind === 'platform') {
      filter = 'AND instrument_id IN (SELECT id FROM instruments WHERE platform = ?)';
      params.push(oneOf(id, 'Platform', PLATFORM_IDS));
    } else if (kind === 'instrument') {
      filter = 'AND instrument_id = ?';
      params.push(integer(id, 'Instrument'));
    } else if (kind !== 'all') throw badRequest('Unknown scope');
    if (currency !== 'USD') {
      const chosen = [...pointsIn(currency, userId)].filter(([instrumentId, item]) => kind === 'all' || (kind === 'platform' ? item.platform === id : instrumentId === Number(id)));
      return historyIn(currency, userId, chosen, range, kind === 'instrument');
    }
    const sums = 'SUM(value_usd) AS value, SUM(invested_usd) AS invested, SUM(withdrawn_usd) AS withdrawn, SUM(pnl_usd) AS pnl';

    if (range === '1D') {
      return db.all(
        `SELECT ts AS t, ${sums} FROM pnl_intraday WHERE user_id = ? ${filter} AND ts >= ? GROUP BY ts ORDER BY ts`,
        ...params, new Date(Date.now() - 86_400_000).toISOString(),
      );
    }
    oneOf(range, 'Range', Object.keys(RANGES));
    const from = RANGES[range] ? addDays(today(), -RANGES[range]) : '';
    const native = kind === 'instrument' ? ', MAX(price) AS price, MAX(price_source) AS source, SUM(quantity) AS quantity' : '';
    return db.all(`SELECT date AS t, ${sums}${native} FROM pnl_points WHERE user_id = ? ${filter} AND date >= ? GROUP BY date ORDER BY date`, ...params, from);
  }

  function historyIn(currency, userId, chosen, range, single) {
    const sums = new Map();
    const add = (t, values, extra) => {
      const row = sums.get(t) || sums.set(t, { t, value: 0, invested: 0, withdrawn: 0, pnl: 0 }).get(t);
      for (const key of ['value', 'invested', 'withdrawn', 'pnl']) row[key] += values[key];
      Object.assign(row, extra);
    };
    if (range === '1D') {
      // Money put in and withdrawn do not change during these points: they start anew whenever a transaction changes.
      const last = new Map(chosen.map(([instrumentId, item]) => [instrumentId, item.points[item.points.length - 1]]));
      const perDollar = 1 / market.fx.lookup(currency)(today());
      for (const row of db.all('SELECT ts, instrument_id, value_usd FROM pnl_intraday WHERE user_id = ? AND ts >= ? ORDER BY ts', userId, new Date(Date.now() - 86_400_000).toISOString())) {
        const point = last.get(row.instrument_id);
        if (!point) continue;
        const value = row.value_usd * perDollar;
        add(row.ts, { value, invested: point.investedUsd, withdrawn: point.withdrawnUsd, pnl: value + point.withdrawnUsd - point.investedUsd });
      }
      return [...sums.values()];
    }
    oneOf(range, 'Range', Object.keys(RANGES));
    const from = RANGES[range] ? addDays(today(), -RANGES[range]) : '';
    for (const [, item] of chosen) {
      for (const p of item.points) {
        if (p.date >= from) add(p.date, { value: p.valueUsd, invested: p.investedUsd, withdrawn: p.withdrawnUsd, pnl: p.pnlUsd }, single ? { price: p.price, source: p.source, quantity: p.quantity } : undefined);
      }
    }
    return [...sums.values()].sort((a, b) => (a.t < b.t ? -1 : 1));
  }

  const router = express.Router();
  const perUser = (limit, windowMs = 60_000) =>
    rateLimit({
      windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => !config.rateLimits,
      keyGenerator: (req) => `user:${req.user.id}`,
      handler: () => {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many requests. Wait a moment and try again.');
      },
    });
  const lookupLimit = perUser(120);
  const writeLimit = perUser(60);

  router.get('/platforms', (req, res) => {
    const counts = new Map(db.all('SELECT platform, COUNT(*) AS n FROM instruments WHERE active = 1 GROUP BY platform').map((row) => [row.platform, row.n]));
    res.json(PLATFORM_IDS.map((id) => ({ id, ...PLATFORMS[id], instruments: counts.get(id) || 0 })));
  });

  router.get('/instruments', lookupLimit, async (req, res) => {
    const platform = oneOf(req.query.platform, 'Platform', PLATFORM_IDS);
    const query = text(req.query.q ?? '', 'Search', { min: 0, max: 60 });
    const offset = integer(req.query.offset ?? 0, 'Offset', { min: 0, max: 100_000 });
    const markets = PLATFORMS[platform].markets || {};
    const currency = req.query.market ? markets[oneOf(req.query.market, 'Market', Object.keys(markets))] : null;
    if (query && !offset) await market.searchLive(platform, query);
    const fundsOnly = req.query.type ? oneOf(req.query.type, 'Type', ['fund']) : null;
    const like = query.replace(/[\\%_]/g, '\\$&');
    // Every word has to appear, in any order. Full-width letters, as typed with a Japanese keyboard, count as normal ones.
    const words = JSON.stringify(like.normalize('NFKC').split(/\s+/).filter(Boolean).slice(0, 8));
    const rows = db.all(
      `SELECT id, platform, symbol, name, type, exchange, currency, price_units AS priceUnits, hint FROM instruments
       WHERE platform = ? AND active = 1 AND (? IS NULL OR currency = ?) AND (? IS NULL OR type = 'Mutual fund')
         AND NOT EXISTS (SELECT 1 FROM json_each(?) WHERE symbol || ' ' || instruments.name || ' ' || hint NOT LIKE '%' || value || '%' ESCAPE '\\')
       ORDER BY CASE WHEN symbol = ? COLLATE NOCASE THEN 0 WHEN symbol LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, rank, symbol LIMIT 41 OFFSET ?`,
      platform, currency, currency, fundsOnly, words, query, `${like}%`, offset,
    );
    res.json({ items: rows.slice(0, 40), more: rows.length > 40 });
  });

  // Finds which investments the words read from a photo could mean.
  router.post('/instruments/match', lookupLimit, (req, res) => {
    const list = (value, pattern, max) => {
      if (!Array.isArray(value)) throw badRequest('Send lists of symbols and words');
      return [...new Set(value.filter((item) => typeof item === 'string' && pattern.test(item)))].slice(0, max);
    };
    const symbols = list(req.body.symbols, /^[A-Z0-9.]{1,12}$/, 60);
    const words = list(req.body.words, /^[\p{L}\d]{4,30}$/u, 30);
    const columns = 'id, platform, symbol, name, type, exchange, currency, price_units AS priceUnits, hint, rank';
    const found = new Map();
    for (const symbol of symbols) for (const row of db.all(`SELECT ${columns} FROM instruments WHERE symbol = ? AND active = 1`, symbol)) found.set(row.id, row);
    for (const word of words) for (const row of db.all(`SELECT ${columns} FROM instruments WHERE name LIKE ? AND active = 1 ORDER BY rank LIMIT 12`, `${word}%`)) found.set(row.id, row);
    res.json([...found.values()]);
  });

  // Older CSX closes are month-end values only; this is the first day after which no gap is longer than a week or two.
  function dailySince(instrument) {
    const dates = db.all('SELECT date FROM prices WHERE series = ? ORDER BY date DESC', seriesOf(instrument)).map((row) => row.date);
    const gap = dates.findIndex((date, index) => index + 1 < dates.length && dates[index + 1] < addDays(date, -14));
    return dates.length ? dates[gap < 0 ? dates.length - 1 : gap] : null;
  }

  router.get('/instruments/:id', (req, res) => {
    const instrument = instrumentById(req.params.id);
    const quote = db.get('SELECT price, as_of FROM quotes WHERE series = ?', seriesOf(instrument));
    res.json({
      id: instrument.id, platform: instrument.platform, symbol: instrument.symbol, name: instrument.name, type: instrument.type,
      exchange: instrument.exchange, currency: instrument.currency, priceUnits: instrument.price_units, hint: instrument.hint, ownPrices: instrument.provider === 'manual', price: quote?.price ?? null, priceAsOf: quote?.as_of ?? null,
      firstMarketDate: db.get('SELECT MIN(date) AS date FROM prices WHERE series = ?', seriesOf(instrument))?.date ?? null,
      dailySince: dailySince(instrument),
      source: instrument.provider === 'mufg' ? 'Mitsubishi UFJ Asset Management' : PLATFORMS[instrument.platform].source,
    });
  });

  router.get('/instruments/:id/quote', lookupLimit, withProgress(async (req, onProgress) => {
    const instrument = instrumentById(req.params.id);
    const timing = readTiming(req.query);
    const [quote] = await track([{ label: `Looking up the ${instrument.symbol} price on ${longDate(timing.date)}`, run: () => market.priceOn(instrument, { ...timing, userId: req.user.id }) }], onProgress);
    const trades = tradesOf(req.user.id, instrument.id).filter((trade) => String(trade.id) !== req.query.except);
    const paidIn = req.query.paidIn ? oneOf(req.query.paidIn, 'Currency', PAY_CURRENCIES) : null;
    return {
      body: {
        // How much of `paidIn` one unit of the investment's currency cost that day.
        ...(paidIn && paidIn !== instrument.currency ? { paidRate: await unitsPer(instrument.currency, paidIn, timing.date).catch(() => null) } : {}),
        price: quote?.price ?? null,
        asOf: quote?.asOf ?? null,
        source: quote?.source ?? null,
        held: Math.max(0, quantityAt(trades, market.splitsOf(instrument), new Date(timing.at).toISOString(), timing.date)),
      },
    };
  }, log));

  router.get('/instruments/:id/prices', (req, res) => {
    const instrument = instrumentById(req.params.id);
    res.json(db.all('SELECT date, close FROM user_prices WHERE user_id = ? AND instrument_id = ? ORDER BY date DESC', req.user.id, instrument.id));
  });

  router.post('/instruments/:id/prices', writeLimit, (req, res) => {
    const instrument = instrumentById(req.params.id);
    const rows = req.body.prices;
    if (!Array.isArray(rows) || !rows.length) throw badRequest('Add at least one date and price');
    if (rows.length > 5000) throw badRequest('Import at most 5,000 prices at a time');
    const clean = rows.map((row, index) => {
      try {
        const date = isoDate(row?.date);
        if (date > today()) throw badRequest('Date is in the future');
        return { date, close: positive(row?.close, 'Price') };
      } catch (error) {
        throw badRequest(`Row ${index + 1}: ${error.message}`);
      }
    });
    db.tx(() => {
      for (const row of clean) {
        db.run('INSERT INTO user_prices (user_id, instrument_id, date, close) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, instrument_id, date) DO UPDATE SET close = excluded.close', req.user.id, instrument.id, row.date, row.close);
      }
      rebuild(req.user.id, { changedId: instrument.id });
    });
    res.json({ saved: clean.length });
  });

  router.delete('/instruments/:id/prices/:date', writeLimit, (req, res) => {
    const instrument = instrumentById(req.params.id);
    db.tx(() => {
      const { changes } = db.run('DELETE FROM user_prices WHERE user_id = ? AND instrument_id = ? AND date = ?', req.user.id, instrument.id, isoDate(req.params.date));
      if (!changes) throw notFound('That price is not in your list');
      rebuild(req.user.id, { changedId: instrument.id });
    });
    res.json({ ok: true });
  });

  router.get('/transactions', (req, res) => {
    const only = req.query.instrumentId ? integer(req.query.instrumentId, 'Instrument') : null;
    const rows = db.all(
      `SELECT t.*, i.platform, i.symbol, i.name, i.currency, i.price_units FROM transactions t JOIN instruments i ON i.id = t.instrument_id
       WHERE t.user_id = ? AND (? IS NULL OR t.instrument_id = ?) ORDER BY t.traded_at DESC, t.id DESC`,
      req.user.id, only, only,
    );
    res.json(rows.map(tradeView));
  });

  router.post('/transactions', writeLimit, withProgress(async (req, onProgress) => {
    const background = req.body.background === true;
    const { trade, calculated } = await (background ? checkTrade : prepareTrade)(req.user.id, req.body, null, onProgress);
    const stamp = new Date().toISOString();
    const id = db.tx(() => {
      const { lastInsertRowid } = db.run(
        `INSERT INTO transactions (user_id, instrument_id, type, traded_at, trade_date, trade_time, quantity, money, fee, fee_percent, paid_currency, paid_money, paid_fee, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        req.user.id, trade.instrument.id, trade.type, new Date(trade.at).toISOString(), trade.date, trade.time, trade.quantity, trade.money, trade.fee, trade.feePercent, trade.paidIn, trade.paidMoney, trade.paidFee, trade.note, stamp, stamp,
      );
      assertLedger(req.user.id, trade.instrument, tradesOf(req.user.id, trade.instrument.id));
      if (!background) rebuild(req.user.id, { changedId: trade.instrument.id });
      return Number(lastInsertRowid);
    });
    calculated(1);
    return { status: 201, body: { id, ...(background ? { job: jobView(calculateLater(req.user.id, trade.instrument)) } : {}) } };
  }, log));

  const ownTrade = (req) => {
    const row = db.get('SELECT * FROM transactions WHERE id = ? AND user_id = ?', integer(req.params.id, 'Transaction'), req.user.id);
    if (!row) throw notFound('That transaction does not exist');
    return row;
  };

  router.put('/transactions/:id', writeLimit, withProgress(async (req, onProgress) => {
    const existing = ownTrade(req);
    const background = req.body.background === true;
    const { trade, calculated } = await (background ? checkTrade : prepareTrade)(req.user.id, req.body, existing, onProgress);
    db.tx(() => {
      const { changes } = db.run(
        `UPDATE transactions SET type = ?, traded_at = ?, trade_date = ?, trade_time = ?, quantity = ?, money = ?, fee = ?, fee_percent = ?, paid_currency = ?, paid_money = ?, paid_fee = ?, note = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        trade.type, new Date(trade.at).toISOString(), trade.date, trade.time, trade.quantity, trade.money, trade.fee, trade.feePercent, trade.paidIn, trade.paidMoney, trade.paidFee, trade.note, new Date().toISOString(), existing.id, req.user.id,
      );
      if (!changes) throw notFound('That transaction does not exist');
      assertLedger(req.user.id, trade.instrument, tradesOf(req.user.id, trade.instrument.id));
      if (!background) rebuild(req.user.id, { changedId: trade.instrument.id });
    });
    calculated(1);
    return { body: { id: existing.id, ...(background ? { job: jobView(calculateLater(req.user.id, trade.instrument)) } : {}) } };
  }, log));

  router.delete('/transactions/:id', writeLimit, (req, res) => {
    const existing = ownTrade(req);
    const instrument = instrumentById(existing.instrument_id);
    db.tx(() => {
      db.run('DELETE FROM transactions WHERE id = ?', existing.id);
      assertLedger(req.user.id, instrument, tradesOf(req.user.id, instrument.id));
      rebuild(req.user.id, { changedId: instrument.id });
    });
    res.json({ ok: true });
  });

  router.get('/portfolio/jobs', (req, res) => res.json([...(jobs.get(req.user.id)?.values() || [])].map(jobView)));
  router.get('/portfolio/summary', async (req, res) => res.json(summary(req.user.id, await viewCurrency(req))));
  router.get('/portfolio/history', async (req, res) => {
    const currency = await viewCurrency(req);
    res.json(history(req.user.id, req.query.scope, req.query.range, currency));
  });
  router.post('/portfolio/refresh', perUser(4), withProgress(async (req, onProgress) => {
    await refreshAll({ onProgress });
    return { body: { ok: true } };
  }, log));

  return { router, refreshAll, rebuild };
}
