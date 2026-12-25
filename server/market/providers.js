import { addDays, dateIn, pool } from '../http.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; Investoracker/1.0)';
const MEF = 'https://data.mef.gov.kh/api/v1/realtime-api';
const BINANCE = 'https://data-api.binance.vision/api/v3';

export function createHttpClient(fetchImpl = fetch) {
  return async function request(url, { json = true, timeout = 20_000, agent = USER_AGENT } = {}) {
    const response = await fetchImpl(url, { headers: { 'User-Agent': agent, Accept: '*/*' }, signal: AbortSignal.timeout(timeout) });
    if (!response.ok) {
      const error = new Error(`${new URL(url).host} answered ${response.status}`);
      error.status = response.status;
      throw error;
    }
    if (json === 'bytes') return Buffer.from(await response.arrayBuffer());
    return json ? response.json() : response.text();
  };
}

const seconds = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
const exchangeDate = (timestamp, offset) => new Date((timestamp + offset) * 1000).toISOString().slice(0, 10);

export const YAHOO_EXCHANGES = {
  NMS: ['NASDAQ', 'USD'], NGM: ['NASDAQ', 'USD'], NCM: ['NASDAQ', 'USD'], NAS: ['Mutual fund', 'USD'],
  NYQ: ['NYSE', 'USD'], ASE: ['NYSE American', 'USD'], PCX: ['NYSE Arca', 'USD'], BTS: ['Cboe', 'USD'],
  HKG: ['HKEX', 'HKD'], SES: ['SGX', 'SGD'], ASX: ['ASX', 'AUD'], JPX: ['Tokyo', 'JPY'], KLS: ['Bursa Malaysia', 'MYR'], TOR: ['TSX', 'CAD'],
};
// Where Yahoo lists the funds Moomoo offers outside Japan. Their currency is not that of the place, so it is asked for.
const FUND_PLACES = { NAS: 'US', PNK: 'Offshore', HKG: 'Hong Kong', SES: 'Singapore' };
const US_ONLY = ['NMS', 'NGM', 'NCM', 'NAS', 'NYQ', 'ASE', 'PCX', 'BTS'];

export function yahoo(request) {
  async function chart(symbol, query) {
    const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?${query}&interval=1d&events=split`;
    let body;
    try {
      body = await request(`https://query1.finance.yahoo.com${path}`);
    } catch (error) {
      if (error.status === 404) throw error;
      body = await request(`https://query2.finance.yahoo.com${path}`);
    }
    const result = body?.chart?.result?.[0];
    if (!result?.meta) throw new Error(`Yahoo Finance has no data for ${symbol}`);
    return result;
  }

  return {
    async daily(symbol, from) {
      const result = await chart(symbol, `period1=${seconds(from)}&period2=${Math.floor(Date.now() / 1000) + 86_400}`);
      const { meta, timestamp = [], events } = result;
      const offset = meta.gmtoffset || 0;
      const closes = result.indicators?.quote?.[0]?.close || [];
      const points = new Map();
      timestamp.forEach((time, index) => {
        if (closes[index] > 0) points.set(exchangeDate(time, offset), closes[index]);
      });
      let quote = null;
      if (meta.regularMarketPrice > 0 && meta.regularMarketTime) {
        points.set(exchangeDate(meta.regularMarketTime, offset), meta.regularMarketPrice);
        quote = { price: meta.regularMarketPrice, asOf: new Date(meta.regularMarketTime * 1000).toISOString() };
      }
      const splits = Object.values(events?.splits || {})
        .filter((split) => split.numerator > 0 && split.denominator > 0)
        .map((split) => ({ date: exchangeDate(split.date, offset), ratio: split.numerator / split.denominator }));
      return { points: [...points].map(([date, close]) => ({ date, close })), splits, quote };
    },

    async search(query, platform) {
      const body = await request(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=20&newsCount=0&listsCount=0`,
        { timeout: 8000 },
      );
      const types = { EQUITY: 'Stock', ETF: 'ETF', ...(platform === 'fidelity' ? { MUTUALFUND: 'Mutual fund' } : {}) };
      const funds = [];
      if (platform === 'moomoo') {
        const found = (body.quotes || []).filter((item) => item.symbol && item.quoteType === 'MUTUALFUND' && FUND_PLACES[item.exchange]).slice(0, 10);
        await pool(found, 4, async (item) => {
          const currency = item.exchange === 'NAS' ? 'USD' : (await chart(item.symbol, 'range=5d').catch(() => null))?.meta.currency;
          if (/^[A-Z]{3}$/.test(currency || '')) funds.push({ symbol: item.symbol, name: item.longname || item.shortname || item.symbol, type: 'Mutual fund', exchange: FUND_PLACES[item.exchange], currency });
        });
      }
      const listed = (body.quotes || [])
        .filter((item) => item.symbol && types[item.quoteType] && YAHOO_EXCHANGES[item.exchange])
        .filter((item) => platform !== 'fidelity' || US_ONLY.includes(item.exchange))
        .map((item) => ({
          symbol: item.symbol,
          name: item.longname || item.shortname || item.symbol,
          type: types[item.quoteType],
          exchange: YAHOO_EXCHANGES[item.exchange][0],
          currency: YAHOO_EXCHANGES[item.exchange][1],
        }));
      return [...listed, ...funds];
    },
  };
}

export function binance(request) {
  return {
    async daily(symbol, from) {
      const points = [];
      let start = Date.parse(`${from}T00:00:00Z`);
      let last = null;
      for (;;) {
        const bars = await request(`${BINANCE}/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&startTime=${start}&limit=1000`);
        for (const bar of bars) {
          points.push({ date: new Date(bar[0]).toISOString().slice(0, 10), close: Number(bar[4]) });
          last = bar;
        }
        if (bars.length < 1000) break;
        start = last[0] + 86_400_000;
      }
      const quote = last && { price: Number(last[4]), asOf: new Date(Math.min(last[6], Date.now())).toISOString() };
      return { points, splits: [], quote };
    },

    async priceAt(symbol, when) {
      const start = Math.floor(when / 1000) * 1000;
      const [bar] = await request(`${BINANCE}/klines?symbol=${encodeURIComponent(symbol)}&interval=1s&startTime=${start}&limit=1`);
      if (!bar || bar[0] - start > 3_600_000) return null;
      return { price: Number(bar[4]), asOf: new Date(bar[0]).toISOString() };
    },

    async catalog() {
      const [info, tickers] = await Promise.all([
        request(`${BINANCE}/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false`, { timeout: 60_000 }),
        request(`${BINANCE}/ticker/24hr?type=MINI`, { timeout: 60_000 }),
      ]);
      const volume = new Map(tickers.map((ticker) => [ticker.symbol, Number(ticker.quoteVolume)]));
      return info.symbols
        .filter((item) => item.quoteAsset === 'USDT')
        .sort((a, b) => (volume.get(b.symbol) || 0) - (volume.get(a.symbol) || 0))
        .map((item, index) => ({ symbol: item.baseAsset, pair: item.symbol, rank: index + 1 }));
    },
  };
}

const number = (value) => Number(String(value ?? '').replace(/,/g, ''));

export function cambodia(request) {
  return {
    async summary() {
      const body = await request(`${MEF}/csx-summary`);
      return (body.data || [])
        .map((row) => ({
          symbol: String(row.stock || row.name || '').trim().toUpperCase(),
          price: number(row.close),
          asOf: new Date(row.created_at).toISOString(),
          date: String(row.created_at).slice(0, 10),
        }))
        .filter((row) => /^[A-Z0-9]{2,12}$/.test(row.symbol) && row.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(row.date));
    },

    async rate(date) {
      const body = await request(`${MEF}/exchange-rate?currency_id=USD&date=${date}`);
      const value = number(body?.data?.average);
      return value > 0 ? value : null;
    },
  };
}

export async function usCatalog(request) {
  const [nasdaq, other] = await Promise.all([
    request('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt', { json: false, timeout: 60_000 }),
    request('https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt', { json: false, timeout: 60_000 }),
  ]);
  return [...parseSymbolFile(nasdaq), ...parseSymbolFile(other)];
}

const OTHER_EXCHANGES = { A: 'NYSE American', N: 'NYSE', P: 'NYSE Arca', Z: 'Cboe', V: 'IEX' };

export function parseSymbolFile(content) {
  const [header, ...lines] = content.split(/\r?\n/).filter(Boolean);
  const columns = header.split('|');
  const at = (name) => columns.indexOf(name);
  const symbolColumn = Math.max(at('Symbol'), at('ACT Symbol'));
  const rows = [];
  for (const line of lines) {
    if (line.startsWith('File Creation Time')) continue;
    const cells = line.split('|');
    if (cells[at('Test Issue')] !== 'N') continue;
    const symbol = cells[symbolColumn];
    rows.push({
      symbol,
      providerSymbol: symbol.replace(/\$/, '-P').replace(/\.W$/, '-WT').replace(/\.U$/, '-UN').replace(/\./, '-'),
      name: cells[at('Security Name')].replace(/\s+-\s+.*$/, '').replace(/\s+(Class [A-Z] )?(Common Stock|Common Shares|Ordinary Shares).*$/i, '').trim(),
      type: cells[at('ETF')] === 'Y' ? 'ETF' : 'Stock',
      exchange: at('Exchange') >= 0 ? OTHER_EXCHANGES[cells[at('Exchange')]] || 'US' : 'NASDAQ',
    });
  }
  return rows;
}

const RATES_PER_PASS = 20;

// USD/KHR is sampled weekly from the National Bank of Cambodia feed. The feed serves one day per call, limits how often it
// may be called and has no old rates, so a pass asks for a few days only (spread over the whole period first) and the
// scheduled refresh completes the rest. Days before the feed begins use the first known rate.
export function createFx({ db, request, timezone, log }) {
  const mef = cambodia(request);
  const quotes = yahoo(request);
  const save = (currency, date, value) =>
    db.run('INSERT INTO fx_rates (currency, date, per_usd) VALUES (?, ?, ?) ON CONFLICT(currency, date) DO UPDATE SET per_usd = excluded.per_usd', currency, date, value);
  const nearby = (currency, date, days) =>
    db.get('SELECT 1 FROM fx_rates WHERE currency = ? AND date BETWEEN ? AND ?', currency, addDays(date, -days), date);

  async function collectKhr(from, today, report) {
    let begins = db.get("SELECT value FROM settings WHERE key = 'fx_khr_begins'")?.value ?? '';
    const weeks = [];
    for (let date = from, index = 0; date < today; date = addDays(date, 7), index += 1) {
      if (date >= begins && !nearby('KHR', date, index ? 6 : 0)) weeks.push({ date, order: index % 4 ? 1 : 0 });
    }
    const dates = [today, ...weeks.sort((a, b) => a.order - b.order).map((week) => week.date)].slice(0, RATES_PER_PASS);
    let done = 0;
    let limited = false;
    await pool(dates, 3, async (date) => {
      if (limited) return;
      if (date >= begins) {
        try {
          const value = await mef.rate(date);
          if (value) save('KHR', date, value);
        } catch (error) {
          if (error.status === 429) limited = true;
          else if (error.status !== 404) throw error;
          else if (date < addDays(today, -30) && !db.get("SELECT 1 FROM fx_rates WHERE currency = 'KHR' AND date < ?", date)) {
            begins = begins > date ? begins : addDays(date, 1);
            db.run("INSERT INTO settings (key, value) VALUES ('fx_khr_begins', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", begins);
          }
        }
      }
      done += 1;
      report(done / dates.length, `Collecting USD/KHR exchange rates, ${done} of ${dates.length}`);
    });
  }

  async function ensure(currency, from, report = () => {}) {
    if (currency === 'USD') return;
    const today = dateIn(timezone);
    try {
      if (currency === 'KHR') {
        await collectKhr(from, today, report);
      } else {
        const first = db.get('SELECT MIN(date) AS first, MAX(date) AS last FROM fx_rates WHERE currency = ?', currency);
        const start = !first.first || first.first > from ? addDays(from, -7) : addDays(first.last, -3);
        const { points } = await quotes.daily(`${currency}=X`, start);
        db.tx(() => points.forEach((point) => save(currency, point.date, point.close)));
      }
    } catch (error) {
      log.warn(`FX ${currency}: ${error.message}`);
    }
  }

  // Fetches older days only when they are missing, for views in another currency than the holdings.
  async function cover(currency, from) {
    if (currency === 'USD') return;
    const first = db.get('SELECT MIN(date) AS date FROM fx_rates WHERE currency = ?', currency)?.date;
    if (!first || (currency !== 'KHR' && first > from)) await ensure(currency, from);
  }

  function perUsd(currency) {
    return db.get('SELECT per_usd FROM fx_rates WHERE currency = ? ORDER BY date DESC LIMIT 1', currency)?.per_usd ?? null;
  }

  // Dates before the first known rate use that first rate; returns null when a currency has no rate at all yet.
  function lookup(currency) {
    if (currency === 'USD') return () => 1;
    // KHR_EARLY holds the rates found in month-end prices; they only serve days before the official feed begins.
    const rows = db.all(
      `SELECT date, per_usd FROM fx_rates WHERE currency = ?1
       UNION ALL SELECT date, per_usd FROM fx_rates WHERE currency = ?1 || '_EARLY' AND date < COALESCE((SELECT MIN(date) FROM fx_rates WHERE currency = ?1), '9999')
       ORDER BY date`,
      currency,
    );
    if (!rows.length) return null;
    return (date) => {
      let low = 0;
      let high = rows.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (rows[middle].date <= date) low = middle;
        else high = middle - 1;
      }
      return 1 / rows[low].per_usd;
    };
  }

  return { ensure, cover, lookup, perUsd };
}
