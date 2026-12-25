import { createProgress } from '../../shared/progress.js';
import { addDays, dateIn } from '../http.js';
import { splitFactor } from '../engine.js';
import { binance, cambodia, createFx, createHttpClient, usCatalog, yahoo } from './providers.js';
import { CODES_URL, FUND, FUND_UNITS, fundCodes, japaneseFunds, mufg, OFFERED_URL, offeredFunds } from './funds.js';
import { LISTING_URL, listings } from './japan.js';
import { currentPrices, marketCap, toRiel } from './marketcap.js';
import { COINS, CSX, FIDELITY_FUNDS, MOOMOO_FUNDS, POPULAR_HK, POPULAR_JP, POPULAR_US } from './seeds.js';

const DAY = 86_400_000;
const LIST_EVERY = 10 * 60_000;
const LIST_AFTER_REFUSAL = 60 * 60_000;
const HISTORY_EVERY = 7 * DAY;

export const seriesOf = (instrument) => `${instrument.provider}:${instrument.provider_symbol}`;

export function createMarket({ db, settings, config, fetchImpl, log = console }) {
  const request = createHttpClient(fetchImpl);
  const providers = { yahoo: yahoo(request), binance: binance(request), mufg: mufg(request) };
  const csx = cambodia(request);
  const site = marketCap(request, { pause: config.pagePause });
  const fx = createFx({ db, request, timezone: config.timezone, log });
  const now = () => new Date().toISOString();

  const upsertInstrument = (row) =>
    db.run(
      `INSERT INTO instruments (platform, symbol, name, type, exchange, currency, provider, provider_symbol, rank, price_units, hint)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, symbol) DO UPDATE SET name = excluded.name, type = excluded.type, exchange = excluded.exchange,
         rank = MIN(rank, excluded.rank), hint = excluded.hint, active = 1`,
      row.platform, row.symbol, row.name, row.type || 'Stock', row.exchange || '', row.currency, row.provider, row.providerSymbol, row.rank ?? 1_000_000, row.priceUnits ?? 1, row.hint ?? '',
    );

  function seedCatalog() {
    db.tx(() => {
      Object.entries(CSX).forEach(([symbol, name], index) =>
        upsertInstrument({ platform: 'csx', symbol, name, exchange: 'CSX', currency: 'KHR', provider: 'csx', providerSymbol: symbol, rank: index + 1 }));
      Object.entries(COINS).forEach(([symbol, name], index) =>
        upsertInstrument({ platform: 'binance', symbol, name, type: 'Crypto', exchange: 'Binance', currency: 'USD', provider: 'binance', providerSymbol: `${symbol}USDT`, rank: index + 1 }));
      for (const platform of ['moomoo', 'fidelity']) {
        POPULAR_US.forEach(([symbol, name, exchange, type], index) =>
          upsertInstrument({ platform, symbol, name, type, exchange, currency: 'USD', provider: 'yahoo', providerSymbol: symbol.replace('.', '-'), rank: (platform === 'fidelity' ? 100 : 0) + index + 1 }));
      }
      POPULAR_HK.forEach(([symbol, name, type], index) =>
        upsertInstrument({ platform: 'moomoo', symbol, name, type, exchange: 'HKEX', currency: 'HKD', provider: 'yahoo', providerSymbol: symbol, rank: 50 + index }));
      POPULAR_JP.forEach(([symbol, name, type], index) =>
        upsertInstrument({ platform: 'moomoo', symbol, name, type, exchange: 'Tokyo', currency: 'JPY', provider: 'yahoo', providerSymbol: symbol, rank: 30 + index }));
      MOOMOO_FUNDS.forEach(([symbol, name, currency = 'USD', exchange = 'US'], index) =>
        upsertInstrument({ platform: 'moomoo', symbol, name, type: FUND, exchange, currency, provider: 'yahoo', providerSymbol: symbol, rank: 80 + index }));
      FIDELITY_FUNDS.forEach(([symbol, name], index) =>
        upsertInstrument({ platform: 'fidelity', symbol, name, type: 'Mutual fund', exchange: 'Mutual fund', currency: 'USD', provider: 'yahoo', providerSymbol: symbol, rank: 50 + index }));
    });
  }

  async function refreshCatalog({ force = false, onProgress = () => {} } = {}) {
    const reports = createProgress([{ label: 'Reading the US stock and ETF list', weight: 2 }, { label: 'Reading the Tokyo stock list' }, { label: 'Reading the Moomoo Japan fund list' }, { label: 'Reading the Binance coin list' }], onProgress);
    const jobs = {
      us: async () => {
        const rows = await usCatalog(request);
        db.tx(() => {
          for (const row of rows) {
            for (const platform of ['moomoo', 'fidelity']) upsertInstrument({ ...row, platform, currency: 'USD', provider: 'yahoo' });
          }
        });
      },
      japan: async () => {
        const rows = listings(await request(LISTING_URL, { json: 'bytes', timeout: 60_000 }));
        if (rows.length < 1000) throw new Error('The JPX listing is incomplete');
        const popular = new Set(POPULAR_JP.map(([symbol]) => symbol));
        db.tx(() => {
          for (const row of rows) {
            if (!popular.has(row.symbol)) upsertInstrument({ ...row, platform: 'moomoo', exchange: 'Tokyo', currency: 'JPY', provider: 'yahoo', providerSymbol: row.symbol, rank: 1_000_000 });
          }
        });
      },
      funds: async () => {
        const [offered, codes, priced] = [
          offeredFunds(await request(OFFERED_URL, { json: false, timeout: 60_000 })),
          fundCodes(await request(CODES_URL, { json: 'bytes', timeout: 60_000 })),
          await providers.mufg.catalog(),
        ];
        if (offered.length < 100 || codes.length < 500 || priced.length < 100) throw new Error('A Japanese fund list is incomplete');
        db.tx(() => {
          const listed = new Map(db.all("SELECT name, symbol FROM instruments WHERE platform = 'moomoo' AND type = ? AND currency = 'JPY'", FUND).map((row) => [row.name, row.symbol]));
          db.run("UPDATE instruments SET active = 0 WHERE platform = 'moomoo' AND type = ? AND currency = 'JPY'", FUND);
          for (const { coded, ...row } of japaneseFunds({ offered, codes, priced })) {
            // A fund that already has an official code keeps it when a list drops the fund.
            const symbol = coded ? row.symbol : listed.get(row.name) || row.symbol;
            upsertInstrument({ ...row, symbol, platform: 'moomoo', type: FUND, exchange: 'Japan', currency: 'JPY', providerSymbol: symbol, priceUnits: FUND_UNITS });
          }
        });
      },
      binance: async () => {
        const rows = await providers.binance.catalog();
        db.tx(() => {
          db.run("UPDATE instruments SET active = 0 WHERE platform = 'binance'");
          for (const row of rows) {
            upsertInstrument({ platform: 'binance', symbol: row.symbol, name: COINS[row.symbol] || row.symbol, type: 'Crypto', exchange: 'Binance', currency: 'USD', provider: 'binance', providerSymbol: row.pair, rank: 100 + row.rank });
          }
        });
      },
    };
    for (const [index, [name, job]] of Object.entries(jobs).entries()) {
      const key = `catalog_${name}_at`;
      if (!force && Date.now() - Date.parse(settings.get(key, '1970-01-01')) < DAY) continue;
      try {
        await job();
        settings.set(key, now());
        settings.remove(`catalog_${name}_error`);
      } catch (error) {
        settings.set(`catalog_${name}_error`, error.message);
        log.warn(`Catalog ${name}: ${error.message}`);
      }
      reports[index](1);
    }
  }

  function savePrices(series, { points, splits = [], quote }) {
    let newSplit = false;
    db.tx(() => {
      for (const { date, close } of points) {
        db.run('INSERT INTO prices (series, date, close) VALUES (?, ?, ?) ON CONFLICT(series, date) DO UPDATE SET close = excluded.close', series, date, close);
      }
      for (const { date, ratio } of splits) {
        const { changes } = db.run('INSERT INTO splits (series, date, ratio) VALUES (?, ?, ?) ON CONFLICT(series, date) DO NOTHING', series, date, ratio);
        if (changes) newSplit = true;
      }
      if (quote) {
        db.run(
          'INSERT INTO quotes (series, price, as_of, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(series) DO UPDATE SET price = excluded.price, as_of = excluded.as_of, updated_at = excluded.updated_at',
          series, quote.price, quote.asOf, now(),
        );
      }
    });
    return newSplit;
  }

  function saveMeta(series, fromDate, error) {
    db.run(
      `INSERT INTO series_meta (series, from_date, synced_at, error) VALUES (?, ?, ?, ?)
       ON CONFLICT(series) DO UPDATE SET from_date = COALESCE(MIN(from_date, excluded.from_date), excluded.from_date, from_date),
         synced_at = excluded.synced_at, error = excluded.error`,
      series, fromDate, now(), error,
    );
  }

  const inFlight = new Map();
  function once(key, job) {
    if (!inFlight.has(key)) inFlight.set(key, job().finally(() => inFlight.delete(key)));
    return inFlight.get(key);
  }

  const storedDates = (series, from) => new Set(db.all('SELECT date FROM prices WHERE series = ? AND date >= ?', series, from).map((row) => row.date));

  // Completes the days a fund skipped at first, some with every refresh, until all days since the purchase are stored.
  async function fillFund(instrument) {
    const series = seriesOf(instrument);
    const from = db.get('SELECT from_date FROM series_meta WHERE series = ?', series)?.from_date;
    const name = `fund_filled_${instrument.provider_symbol}`;
    const before = settings.get(name, dateIn(config.timezone));
    if (!from || before <= from) return;
    try {
      const { points, reached } = await providers.mufg.fill(instrument.provider_symbol, from, before, storedDates(series, from));
      savePrices(series, { points });
      settings.set(name, reached);
    } catch (error) {
      log.warn(`Prices ${series}: ${error.message}`);
    }
  }

  async function sync(instrument, from) {
    const series = seriesOf(instrument);
    return once(`${series}|${from}`, async () => {
      const provider = providers[instrument.provider];
      const covered = db.get('SELECT from_date FROM series_meta WHERE series = ?', series)?.from_date;
      const history = await provider.daily(instrument.provider_symbol, from, instrument.provider === 'mufg' ? storedDates(series, from) : undefined);
      // A new split rescales the provider's whole history, so previously stored closes must be fetched again.
      if (savePrices(series, history) && covered && covered < from) {
        savePrices(series, await provider.daily(instrument.provider_symbol, covered));
      }
      saveMeta(series, covered && covered < from ? covered : from, null);
    });
  }

  // Makes sure closes from `date` onwards are stored. Failures are recorded and retried by the next refresh.
  async function ensureHistory(instrument, date) {
    if (instrument.provider === 'manual') return undefined;
    if (instrument.provider === 'csx') return ensureCsxHistory(instrument);
    const series = seriesOf(instrument);
    const from = addDays(date, -10);
    const meta = db.get('SELECT from_date FROM series_meta WHERE series = ?', series);
    if (meta?.from_date && meta.from_date <= from) return;
    try {
      await sync(instrument, from);
    } catch (error) {
      saveMeta(series, null, error.message);
      log.warn(`Prices ${series}: ${error.message}`);
    }
  }

  // Month-end closes of a CSX share. Companies the site does not list only have the official feed.
  async function ensureCsxHistory(instrument) {
    const series = seriesOf(instrument);
    const synced = db.get('SELECT synced_at, from_date FROM series_meta WHERE series = ?', series);
    if (synced?.from_date && Date.now() - Date.parse(synced.synced_at) < HISTORY_EVERY) return undefined;
    return once(`${series}|history`, async () => {
      await readList();
      const slug = JSON.parse(settings.get('marketcap_pages', '{}'))[instrument.provider_symbol];
      if (!slug) return;
      try {
        const points = toRiel(await site.history(slug), fx.perUsd('KHR'));
        db.tx(() => {
          for (const { date, close, rate } of points) {
            db.run('INSERT INTO prices (series, date, close) VALUES (?, ?, ?) ON CONFLICT(series, date) DO NOTHING', series, date, close);
            if (rate) db.run("INSERT INTO fx_rates (currency, date, per_usd) VALUES ('KHR_EARLY', ?, ?) ON CONFLICT(currency, date) DO NOTHING", date, rate);
          }
          if (points.length) saveMeta(series, points[0].date, null);
        });
      } catch (error) {
        saveMeta(series, null, error.message);
        log.warn(`Prices ${series}: ${error.message}`);
      }
    });
  }

  // Whether daily closes from this day on are stored. The CSX has no complete daily history to wait for, and funds without
  // an open source only have what their holder adds.
  function hasHistory(instrument, date) {
    if (['csx', 'manual'].includes(instrument.provider)) return true;
    const from = db.get('SELECT from_date FROM series_meta WHERE series = ?', seriesOf(instrument))?.from_date;
    return Boolean(from && from <= addDays(date, -10));
  }

  async function refreshInstrument(instrument, firstTradeDate) {
    if (instrument.provider === 'manual') return undefined;
    if (instrument.provider === 'csx') return ensureCsxHistory(instrument);
    const series = seriesOf(instrument);
    await ensureHistory(instrument, firstTradeDate);
    const last = db.get('SELECT MAX(date) AS date FROM prices WHERE series = ?', series)?.date;
    if (!last) return;
    try {
      await sync(instrument, addDays(last, -5));
      if (instrument.provider === 'mufg') await fillFund(instrument);
    } catch (error) {
      saveMeta(series, null, error.message);
      log.warn(`Prices ${series}: ${error.message}`);
    }
  }

  const addCsx = (symbol, name) =>
    upsertInstrument({ platform: 'csx', symbol, name: CSX[symbol] || name || symbol, exchange: 'CSX', currency: 'KHR', provider: 'csx', providerSymbol: symbol, rank: 100 });

  // The price list of companiesmarketcap.com, kept for a while so refreshing often does not load the site often.
  let list = { rows: [], next: 0 };
  function readList() {
    if (Date.now() < list.next) return Promise.resolve(list.rows);
    return once('marketcap|list', async () => {
      try {
        const rows = await site.list();
        list = { rows, next: Date.now() + LIST_EVERY };
        settings.set('marketcap_pages', JSON.stringify(Object.fromEntries(rows.map((row) => [row.symbol, row.slug]))));
        settings.set('marketcap_synced_at', now());
        settings.remove('marketcap_error');
      } catch (error) {
        list = { rows: [], next: Date.now() + ([403, 429].includes(error.status) ? LIST_AFTER_REFUSAL : LIST_EVERY) };
        settings.set('marketcap_error', error.message);
        log.warn(`CompaniesMarketCap: ${error.message}`);
      }
      return list.rows;
    });
  }

  async function readOfficial() {
    try {
      const rows = await csx.summary();
      if (!rows.length) throw new Error('The CSX feed returned no prices');
      settings.set('csx_synced_at', now());
      settings.remove('csx_error');
      return rows;
    } catch (error) {
      settings.set('csx_error', error.message);
      log.warn(`CSX: ${error.message}`);
      return [];
    }
  }

  // Today's prices come from companiesmarketcap.com. The official feed adds exact closes, often some days late, and the
  // companies the site does not list.
  async function refreshCsx() {
    const [rows, official] = await Promise.all([readList(), readOfficial()]);
    const today = dateIn(config.timezone);
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    db.tx(() => {
      for (const row of official) {
        addCsx(row.symbol);
        savePrices(`csx:${row.symbol}`, { points: [{ date: row.date, close: row.price }] });
        const quoted = db.get('SELECT as_of FROM quotes WHERE series = ?', `csx:${row.symbol}`)?.as_of;
        if (!quoted || row.asOf > quoted || row.date === today) savePrices(`csx:${row.symbol}`, { points: [], quote: { price: row.price, asOf: row.asOf } });
      }
      const exactToday = new Set(official.filter((row) => row.date === today).map((row) => row.symbol));
      const lastClose = (symbol) => db.get('SELECT close FROM prices WHERE series = ? ORDER BY date DESC LIMIT 1', `csx:${symbol}`)?.close ?? null;
      const current = weekday === 0 || weekday === 6 ? [] : currentPrices(rows, lastClose, fx.perUsd('KHR'));
      for (const row of rows) addCsx(row.symbol, row.name);
      for (const { symbol, close } of current) {
        if (!exactToday.has(symbol)) savePrices(`csx:${symbol}`, { points: [{ date: today, close }], quote: { price: close, asOf: settings.get('marketcap_synced_at') } });
      }
    });
  }
  const priceSeries = (instrument, userId) => {
    const merged = new Map();
    if (userId) {
      for (const row of db.all('SELECT date, close FROM user_prices WHERE user_id = ? AND instrument_id = ?', userId, instrument.id)) {
        merged.set(row.date, { ...row, source: 'user' });
      }
    }
    for (const row of db.all('SELECT date, close FROM prices WHERE series = ?', seriesOf(instrument))) merged.set(row.date, { ...row, source: 'market' });
    return [...merged.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  };

  const splitsOf = (instrument) => db.all('SELECT date, ratio FROM splits WHERE series = ? ORDER BY date', seriesOf(instrument));

  // Older fund prices may still be weekly, so the value of the asked day, or the last one before it, is fetched by itself.
  async function collectFundDay(instrument, date) {
    const series = seriesOf(instrument);
    try {
      for (let day = date; day >= addDays(date, -10); day = addDays(day, -1)) {
        if (db.get('SELECT 1 FROM prices WHERE series = ? AND date = ?', series, day)) return;
        if (new Date(`${day}T00:00:00Z`).getUTCDay() % 6 === 0) continue;
        const point = await providers.mufg.on(instrument.provider_symbol, day);
        if (point) return void savePrices(series, { points: [point] });
      }
    } catch (error) {
      log.warn(`Prices ${series}: ${error.message}`);
    }
  }

  // Price per share as it was quoted on that day (splits undone), or null when no source knows it.
  async function priceOn(instrument, { date, at, userId }) {
    const today = dateIn(config.timezone);
    if (instrument.provider === 'binance' && Date.now() - at > 120_000) {
      try {
        const exact = await providers.binance.priceAt(instrument.provider_symbol, at);
        if (exact) return { price: exact.price, asOf: exact.asOf, source: 'market' };
      } catch (error) {
        log.warn(`Binance price at time: ${error.message}`);
      }
    }
    if (date >= today) await refreshInstrument(instrument, date);
    else await ensureHistory(instrument, date);
    if (instrument.provider === 'mufg') await collectFundDay(instrument, date < today ? date : today);
    const known = priceSeries(instrument, userId).filter((row) => row.date <= date && row.date >= addDays(date, -10)).pop();
    if (!known) return null;
    return { price: known.close * splitFactor(splitsOf(instrument), date), asOf: known.date, source: known.source };
  }

  const searchCache = new Map();
  async function searchLive(platform, query) {
    if (!['moomoo', 'fidelity'].includes(platform) || query.length < 2) return;
    const key = `${platform}|${query.toLowerCase()}`;
    if (Date.now() - (searchCache.get(key) || 0) < 600_000) return;
    try {
      const rows = await providers.yahoo.search(query, platform);
      if (searchCache.size > 2000) searchCache.clear();
      searchCache.set(key, Date.now());
      db.tx(() => {
        for (const row of rows) {
          // US listings come from the official symbol files, which use BRK.B where Yahoo uses BRK-B.
          if (db.get('SELECT 1 FROM instruments WHERE platform = ? AND provider_symbol = ?', platform, row.symbol)) continue;
          upsertInstrument({ ...row, platform, provider: 'yahoo', providerSymbol: row.symbol, rank: 500_000 });
        }
      });
    } catch (error) {
      log.warn(`Symbol search: ${error.message}`);
    }
  }

  return { fx, seedCatalog, refreshCatalog, refreshCsx, refreshInstrument, ensureHistory, hasHistory, priceSeries, splitsOf, priceOn, searchLive };
}
