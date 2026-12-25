import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { addDays, badRequest, dateIn, HttpError, integer, isoDate, notFound, oneOf, pool, positive, text } from './http.js';
import { buildPoints, findOverdraw, quantityAt } from './engine.js';
import { seriesOf } from './market/index.js';
import { PLATFORMS } from './market/seeds.js';

const PLATFORM_IDS = Object.keys(PLATFORMS);
const INTRADAY_DAYS = 14;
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
   * Stores one profit-and-loss point per holding per day. The full history is recalculated every time and only rows
   * that differ are written, so late prices, splits or corrected exchange rates repair older points by themselves.
   */
  function rebuild(userId, { changedId = null } = {}) {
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
  let running = null;
  function refreshAll({ csx = true } = {}) {
    running ??= (async () => {
      const held = db.all(
        `SELECT i.*, MIN(t.trade_date) AS first_date FROM instruments i JOIN transactions t ON t.instrument_id = i.id GROUP BY i.id`,
      );
      if (csx) await market.refreshCsx();
      const firstByCurrency = new Map([['KHR', addDays(today(), -7)]]);
      const bySeries = new Map();
      for (const row of held) {
        const known = firstByCurrency.get(row.currency);
        if (!known || row.first_date < known) firstByCurrency.set(row.currency, row.first_date);
        const series = seriesOf(row);
        if (!bySeries.has(series) || row.first_date < bySeries.get(series).first_date) bySeries.set(series, row);
      }
      for (const [currency, from] of firstByCurrency) await market.fx.ensure(currency, from);

      await pool(bySeries.values(), 4, (row) => market.refreshInstrument(row, row.first_date));

      for (const { user_id: userId } of db.all('SELECT DISTINCT user_id FROM transactions')) {
        rebuild(userId);
        await new Promise((resolve) => setImmediate(resolve));
      }
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function readTiming(body) {
    const date = isoDate(body.date);
    if (typeof body.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time)) throw badRequest('Time must look like 14:30');
    const at = Date.parse(body.at);
    if (!Number.isFinite(at) || Math.abs(at - Date.parse(`${date}T${body.time}:00Z`)) > 15 * 3_600_000) throw badRequest('Date and time do not match');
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
    const fee = given(body.fee) ? positive(body.fee, 'Fee', { zero: true }) : 0;
    const note = text(body.note, 'Note', { min: 0, max: 200 });
    if (quantity === null && money === null) throw badRequest('Enter the quantity, the money, or both');

    if (quantity === null || money === null) {
      const quote = await market.priceOn(instrument, { ...timing, userId });
      if (!quote) {
        throw new HttpError(422, 'PRICE_UNAVAILABLE', `No price is available for ${instrument.symbol} on ${timing.date}. Enter both the quantity and the money.`);
      }
      if (money === null) money = quantity * quote.price;
      else {
        quantity = money / quote.price;
        if (type === 'WITHDRAW') {
          // Money is rounded to cents, so a full withdrawal by amount can miss the exact holding by a fraction.
          const held = quantityAt(tradesOf(userId, instrument.id).filter((t) => t.id !== existing?.id), market.splitsOf(instrument), new Date(timing.at).toISOString(), timing.date);
          if (held > 0 && Math.abs(quantity - held) / held < 0.0005) quantity = held;
        }
      }
    }
    if (type === 'WITHDRAW' && fee > money) throw badRequest('The fee is larger than the money withdrawn');
    return { instrument, type, ...timing, quantity, money, fee, note };
  }

  function assertLedger(userId, instrument, trades) {
    const date = findOverdraw(trades, market.splitsOf(instrument));
    if (date) throw new HttpError(422, 'NOT_ENOUGH_HELD', `This would withdraw more ${instrument.symbol} than you held on ${date}.`);
  }

  async function prepareHistory(instrument, date) {
    await Promise.all([market.ensureHistory(instrument, date), market.fx.ensure(instrument.currency, date)]);
    if (!market.fx.lookup(instrument.currency)) {
      throw new HttpError(503, 'FX_UNAVAILABLE', `The ${instrument.currency} exchange rate could not be collected. Try again in a minute.`);
    }
  }

  const tradeView = (row) => ({
    id: row.id,
    instrumentId: row.instrument_id,
    platform: row.platform,
    symbol: row.symbol,
    name: row.name,
    currency: row.currency,
    type: row.type,
    date: row.trade_date,
    time: row.trade_time,
    at: row.traded_at,
    quantity: row.quantity,
    money: row.money,
    fee: row.fee,
    price: row.money / row.quantity,
    note: row.note,
    createdAt: row.created_at,
  });

  const latestPoints = (userId) =>
    db.all(
      `SELECT i.*, p.*, q.as_of, q.updated_at,
         (SELECT MIN(trade_date) FROM transactions t WHERE t.user_id = p.user_id AND t.instrument_id = p.instrument_id) AS first_date,
         (SELECT pnl_usd FROM pnl_points y WHERE y.user_id = p.user_id AND y.instrument_id = p.instrument_id AND y.date < p.date ORDER BY y.date DESC LIMIT 1) AS previous_pnl_usd
       FROM pnl_points p
       JOIN instruments i ON i.id = p.instrument_id
       LEFT JOIN quotes q ON q.series = i.provider || ':' || i.provider_symbol
       WHERE p.user_id = ? AND p.date = (SELECT MAX(date) FROM pnl_points m WHERE m.user_id = p.user_id AND m.instrument_id = p.instrument_id)
       ORDER BY p.value_usd DESC, i.symbol`,
      userId,
    );

  function summary(userId) {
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
      khrPerUsd: market.fx.perUsd('KHR'),
      refreshMinutes: config.refreshMinutes,
      updatedAt: db.get('SELECT MAX(ts) AS ts FROM pnl_intraday WHERE user_id = ?', userId)?.ts ?? null,
    };
  }

  function history(userId, scope, range) {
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
    if (query && !offset) await market.searchLive(platform, query);
    const like = query.replace(/[\\%_]/g, '\\$&');
    const rows = db.all(
      `SELECT id, platform, symbol, name, type, exchange, currency FROM instruments
       WHERE platform = ? AND active = 1 AND (symbol LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')
       ORDER BY CASE WHEN symbol = ? COLLATE NOCASE THEN 0 WHEN symbol LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, rank, symbol LIMIT 41 OFFSET ?`,
      platform, `%${like}%`, `%${like}%`, query, `${like}%`, offset,
    );
    res.json({ items: rows.slice(0, 40), more: rows.length > 40 });
  });

  router.get('/instruments/:id', (req, res) => {
    const instrument = instrumentById(req.params.id);
    const quote = db.get('SELECT price, as_of FROM quotes WHERE series = ?', seriesOf(instrument));
    res.json({
      id: instrument.id, platform: instrument.platform, symbol: instrument.symbol, name: instrument.name, type: instrument.type,
      exchange: instrument.exchange, currency: instrument.currency, price: quote?.price ?? null, priceAsOf: quote?.as_of ?? null,
      firstMarketDate: db.get('SELECT MIN(date) AS date FROM prices WHERE series = ?', seriesOf(instrument))?.date ?? null,
      source: PLATFORMS[instrument.platform].source,
    });
  });

  router.get('/instruments/:id/quote', lookupLimit, async (req, res) => {
    const instrument = instrumentById(req.params.id);
    const timing = readTiming(req.query);
    const [quote] = await Promise.all([market.priceOn(instrument, { ...timing, userId: req.user.id }), market.fx.ensure(instrument.currency, timing.date)]);
    const trades = tradesOf(req.user.id, instrument.id).filter((trade) => String(trade.id) !== req.query.except);
    res.json({
      price: quote?.price ?? null,
      asOf: quote?.asOf ?? null,
      source: quote?.source ?? null,
      held: Math.max(0, quantityAt(trades, market.splitsOf(instrument), new Date(timing.at).toISOString(), timing.date)),
    });
  });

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
      `SELECT t.*, i.platform, i.symbol, i.name, i.currency FROM transactions t JOIN instruments i ON i.id = t.instrument_id
       WHERE t.user_id = ? AND (? IS NULL OR t.instrument_id = ?) ORDER BY t.traded_at DESC, t.id DESC`,
      req.user.id, only, only,
    );
    res.json(rows.map(tradeView));
  });

  router.post('/transactions', writeLimit, async (req, res) => {
    const trade = await readTrade(req.user.id, req.body);
    await prepareHistory(trade.instrument, trade.date);
    const stamp = new Date().toISOString();
    const id = db.tx(() => {
      const { lastInsertRowid } = db.run(
        `INSERT INTO transactions (user_id, instrument_id, type, traded_at, trade_date, trade_time, quantity, money, fee, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        req.user.id, trade.instrument.id, trade.type, new Date(trade.at).toISOString(), trade.date, trade.time, trade.quantity, trade.money, trade.fee, trade.note, stamp, stamp,
      );
      assertLedger(req.user.id, trade.instrument, tradesOf(req.user.id, trade.instrument.id));
      rebuild(req.user.id, { changedId: trade.instrument.id });
      return Number(lastInsertRowid);
    });
    res.status(201).json({ id });
  });

  const ownTrade = (req) => {
    const row = db.get('SELECT * FROM transactions WHERE id = ? AND user_id = ?', integer(req.params.id, 'Transaction'), req.user.id);
    if (!row) throw notFound('That transaction does not exist');
    return row;
  };

  router.put('/transactions/:id', writeLimit, async (req, res) => {
    const existing = ownTrade(req);
    const trade = await readTrade(req.user.id, req.body, existing);
    await prepareHistory(trade.instrument, trade.date);
    db.tx(() => {
      const { changes } = db.run(
        `UPDATE transactions SET type = ?, traded_at = ?, trade_date = ?, trade_time = ?, quantity = ?, money = ?, fee = ?, note = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        trade.type, new Date(trade.at).toISOString(), trade.date, trade.time, trade.quantity, trade.money, trade.fee, trade.note, new Date().toISOString(), existing.id, req.user.id,
      );
      if (!changes) throw notFound('That transaction does not exist');
      assertLedger(req.user.id, trade.instrument, tradesOf(req.user.id, trade.instrument.id));
      rebuild(req.user.id, { changedId: trade.instrument.id });
    });
    res.json({ id: existing.id });
  });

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

  router.get('/portfolio/summary', (req, res) => res.json(summary(req.user.id)));
  router.get('/portfolio/history', (req, res) => res.json(history(req.user.id, req.query.scope, req.query.range)));
  router.post('/portfolio/refresh', perUser(4), async (req, res) => {
    await refreshAll();
    res.json({ ok: true });
  });

  return { router, refreshAll, rebuild };
}
