import path from 'node:path';
import zlib from 'node:zlib';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { addDays, dateIn } from '../server/http.js';

export const TODAY = dateIn('Asia/Phnom_Penh');
export const daysAgo = (days) => addDays(TODAY, -days);
const DAY = 86_400_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// A minimal Excel file, by default with the columns of the JPX listing.
export function jpxFile(rows, titles = [['Effective Date', 'Local Code', 'Name (English)', 'Section/Products']]) {
  const strings = [];
  const cell = (value, column, row) => `<c r="${column}${row}" t="s"><v>${strings.push(value) - 1}</v></c>`;
  const sheet = `<worksheet><sheetData>${[...titles, ...rows].map((values, i) => `<row r="${i + 1}">${values.map((value, j) => cell(value, 'ABCDE'[j], i + 1)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = [['xl/worksheets/sheet1.xml', sheet], ['xl/sharedStrings.xml', `<sst>${strings.map((value) => `<si><t>${value.replace(/&/g, '&amp;')}</t><rPh sb="0" eb="1"><t>ヨミ</t></rPh></si>`).join('')}</sst>`]];
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = zlib.deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

/**
 * Stands in for every price source. `market.yahoo[symbol]` and `market.binance[pair]` map a date to a close;
 * tests change them to simulate price moves, splits and outages.
 */
export function fakeMarket() {
  const market = {
    down: false,
    calls: [],
    yahoo: { AAPL: () => 100, SPLT: () => 10, SELL: () => 100, EDIT: () => 100, WAVE: () => 100, MSFT: () => 50, HKCO: () => 80 },
    splits: {},
    binance: { BTCUSDT: () => 50_000 },
    csx: [{ stock: 'ABC', close: '10,000', created_at: `${daysAgo(2)}T17:30:00+07:00` }, { stock: 'NEWCO', close: '2,500', created_at: `${daysAgo(2)}T17:30:00+07:00` }, { stock: 'HALT', close: '-', created_at: `${daysAgo(2)}T17:30:00+07:00` }],
    khr: () => 4000,
    // companiesmarketcap.com: { SYMBOL: { usd, history: [[date, riel, rate]] } }
    site: null,
    jpx: null,
    // Moomoo Japan's fund list: { offered: [[name, company]], codes: [[code, name, company]], mufg: { code: { name, nav(date) } } }
    funds: null,
    fx: () => 8,
    google: null,
  };
  market.fetch = async (input) => {
    const url = new URL(input);
    market.calls.push(url.href);
    if (url.host === 'oauth2.googleapis.com') return json(market.google || {}, market.google ? 200 : 400);
    if (market.down) throw new Error('network down');
    if (url.host === 'www.jpx.co.jp') return market.jpx ? new Response(market.jpx) : json({}, 404);
    if (url.host === 'www.moomoo.com' || url.host === 'www.imaj.or.jp' || url.host === 'developer.am.mufg.jp') {
      if (!market.funds) return json({}, 503);
      if (url.host === 'www.moomoo.com') return new Response(`<table><tr><td>取扱本数</td><td>ファンド名称</td><td>運用会社名</td></tr>${market.funds.offered.map(([name, company], i) => `<tr><td>${i + 1}</td><td>${name.replace(/&/g, '&amp;')}</td><td>${company}</td><td>〇</td><td>〇</td></tr>`).join('')}</table>`);
      if (url.host === 'www.imaj.or.jp') return new Response(jpxFile(market.funds.codes.map(([code, name, company]) => ['20230621', '追加', code, name, company]), [['対象商品リスト'], ['リスト更新日', '追加・変更の別', '投信協会ファンドコード', 'ファンド名称', '運用会社名']]));
      const row = (code, date) => ({ association_fund_cd: code, fund_name: market.funds.mufg[code].name, base_date: date.replaceAll('-', ''), nav: market.funds.mufg[code].nav(date), netassets: market.funds.mufg[code].size || 1 });
      const [, code] = url.pathname.match(/association_fund_cd\/(\w+)/) || [];
      const date = url.pathname.match(/base_date\/(\d{8})/)?.[1].replace(/(\d{4})(\d{2})/, '$1-$2-') || TODAY;
      const rows = (code ? [code] : Object.keys(market.funds.mufg)).map((item) => row(item, date)).filter((item) => item.nav > 0);
      return json({ result: { status: rows.length ? 200 : 404 }, datasets: rows.length ? rows : null });
    }
    if (url.host === 'companiesmarketcap.com') {
      if (!market.site) return json({}, 503);
      const slug = url.pathname.split('/')[1];
      if (slug === 'cambodia') return new Response(`<table><tr><th>Name</th></tr>${Object.entries(market.site).map(([symbol, item]) => `<tr><td><a href="/${symbol.toLowerCase()}-company/overview/"><div class="company-name">${symbol} &amp; Co</div><div class="company-code"><span class="rank">1</span>${symbol}.KH</div></a></td><td><div class="price">$${item.usd.toFixed(2)}</div></td></tr>`).join('')}</table>`);
      const item = market.site[slug.replace('-company', '').toUpperCase()];
      return new Response(`<script>data = ${JSON.stringify([...item.history.map(([date, riel, rate]) => ({ d: Date.parse(date) / 1000, v: riel / rate })), { d: Date.now() / 1000, v: item.usd }])};</script>`);
    }
    if (url.pathname.endsWith('/csx-summary')) return json({ data: market.csx });
    if (url.pathname.endsWith('/exchange-rate') && market.khr(url.searchParams.get('date')) === null) return json({}, 404);
    if (url.pathname.endsWith('/exchange-rate')) return json({ data: { average: market.khr(url.searchParams.get('date')) } });
    if (url.pathname.includes('/finance/search')) {
      if (/income/i.test(url.searchParams.get('q'))) return json({ quotes: [{ symbol: '0P0001.HK', longname: 'Income Fund USD', quoteType: 'MUTUALFUND', exchange: 'HKG' }, { symbol: 'INCFX', longname: 'Income Fund', quoteType: 'MUTUALFUND', exchange: 'NAS' }, { symbol: 'OTCINC', longname: 'Income Corp', quoteType: 'EQUITY', exchange: 'PNK' }] });
      return json({ quotes: [{ symbol: '0700.HK', longname: 'Tencent Holdings Limited', quoteType: 'EQUITY', exchange: 'HKG' }, { symbol: 'EVIL', longname: 'Unsupported venue', quoteType: 'EQUITY', exchange: 'XXX' }] });
    }
    if (url.pathname.includes('/finance/chart/')) {
      const symbol = decodeURIComponent(url.pathname.split('/').pop());
      const close = symbol.endsWith('=X') ? (date) => market.fx(symbol.slice(0, 3), date) : market.yahoo[symbol];
      if (!close) return json({ chart: { result: null } }, 404);
      const timestamp = [];
      const closes = [];
      for (let time = Number(url.searchParams.get('period1') || Date.parse(TODAY) / 1000) * 1000; time <= Date.parse(`${TODAY}T00:00:00Z`); time += DAY) {
        timestamp.push(time / 1000);
        closes.push(close(new Date(time).toISOString().slice(0, 10)));
      }
      const from = new Date(Number(url.searchParams.get('period1') || 0) * 1000).toISOString().slice(0, 10);
      const splits = Object.fromEntries((market.splits[symbol] || []).filter((split) => split.date >= from).map((split) => [split.date, { date: Date.parse(`${split.date}T00:00:00Z`) / 1000, numerator: split.ratio, denominator: 1 }]));
      return json({ chart: { result: [{ meta: { gmtoffset: 0, currency: 'USD', regularMarketPrice: closes.at(-1), regularMarketTime: timestamp.at(-1) }, timestamp, events: { splits }, indicators: { quote: [{ close: closes }] } }] } });
    }
    if (url.pathname.endsWith('/klines')) {
      const close = market.binance[url.searchParams.get('symbol')];
      const start = Number(url.searchParams.get('startTime'));
      const bar = (time, length) => [time, '0', '0', '0', String(close(new Date(time).toISOString().slice(0, 10))), '0', time + length - 1];
      if (url.searchParams.get('interval') === '1m') return json([bar(start, 60_000)]);
      const bars = [];
      for (let time = start; time <= Date.now() && bars.length < 1000; time += DAY) bars.push(bar(time, DAY));
      return json(bars);
    }
    return json({}, 404);
  };
  return market;
}

export async function startApp({ rateLimits = false, distDir = path.resolve('test/fixtures/dist'), config: overrides = {} } = {}) {
  const market = fakeMarket();
  const db = openDatabase(':memory:');
  const config = { dev: false, version: '9.9.9', releaseDate: '2026-01-31', buildId: 'test-build', secret: 'test-secret-test-secret-test-secret', publicUrl: '', trustProxy: 0, timezone: 'Asia/Phnom_Penh', refreshMinutes: 5, pagePause: 0, rateLimits, ...overrides };
  const quiet = { warn() {}, error() {} };
  const created = createApp({ db, config, fetchImpl: market.fetch, log: quiet, distDir });
  created.serveClient();
  created.handleErrors();
  created.market.seedCatalog();
  const add = (platform, symbol, provider, providerSymbol, currency = 'USD') =>
    Number(db.run('INSERT INTO instruments (platform, symbol, name, currency, provider, provider_symbol) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', platform, symbol, symbol, currency, provider, providerSymbol).lastInsertRowid);
  for (const symbol of ['SPLT', 'SELL', 'EDIT', 'WAVE']) add('moomoo', symbol, 'yahoo', symbol);
  add('moomoo', 'HKCO', 'yahoo', 'HKCO', 'HKD');
  await created.market.refreshCsx();
  await created.market.fx.ensure('KHR', daysAgo(7));
  const server = await new Promise((resolve) => {
    const instance = created.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const instrument = (platform, symbol) => db.get('SELECT id FROM instruments WHERE platform = ? AND symbol = ?', platform, symbol).id;

  function client() {
    const jar = new Map();
    async function call(method, url, body, { headers = {}, raw = false } = {}) {
      const response = await fetch(base + url, {
        method,
        redirect: 'manual',
        headers: { 'X-Requested-With': 'investoracker', Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        const at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1));
        else jar.delete(pair.slice(0, at));
      }
      const content = await response.text();
      let data = content;
      try {
        data = JSON.parse(content);
      } catch {
        // Not every route answers with JSON.
      }
      return { status: response.status, data, headers: response.headers, code: data?.error?.code };
    }
    return {
      jar, call,
      get: (url, options) => call('GET', url, undefined, options),
      post: (url, body = {}, options) => call('POST', url, body, options),
      put: (url, body, options) => call('PUT', url, body, options),
      patch: (url, body, options) => call('PATCH', url, body, options),
      delete: (url, options) => call('DELETE', url, undefined, options),
    };
  }

  async function signUp(name) {
    const user = client();
    const { data } = await user.post('/api/auth/register', { name, email: `${name}@example.com`, password: `password-of-${name}` });
    user.id = data.user.id;
    return user;
  }
  async function activeUser(admin, name) {
    const user = await signUp(name);
    await admin.patch(`/api/admin/users/${user.id}`, { status: 'active' });
    return user;
  }

  return { ...created, db, market: created.market, source: market, base, client, signUp, activeUser, instrument, close: () => new Promise((resolve) => { server.close(() => { db.close(); resolve(); }); server.closeAllConnections(); }) };
}

export const trade = (instrumentId, type, date, values) => ({ instrumentId, type, date, time: '10:00', at: `${date}T03:00:00.000Z`, ...values });
export const near = (actual, expected, tolerance = 0.01) => Math.abs(actual - expected) <= tolerance;
