import crypto from 'node:crypto';
import { addDays, dateIn, pool } from '../http.js';
import { readSheet } from './japan.js';

// Japanese funds are quoted per 10,000 units. Stored prices are per unit, like those of every other investment.
export const FUND_UNITS = 10_000;
export const FUND = 'Mutual fund';

export const OFFERED_URL = 'https://www.moomoo.com/jp/support/topic7_272';
export const CODES_URL = 'https://www.imaj.or.jp/find/nisa_growth_productslist/xlsx-cms/unlisted_fund_for_investor.xlsx';
const MUFG = 'https://developer.am.mufg.jp';

const DAILY_DAYS = 92;
const FILL_PER_PASS = 40;
const LATEST_FOR = 30 * 60_000;

const plain = (name) => name.normalize('NFKC').replace(/\s+/g, ' ').trim();
// Lists write the same fund with other spaces, brackets and dashes, and some add a nickname.
const key = (name) => plain(name).toLowerCase().replace(/\(?愛称.*$/, '').replace(/[^\p{L}\p{N}+&]|ー/gu, '');
const decode = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// The table of Moomoo Japan's help page: number, fund name, management company, and two NISA columns.
export function offeredFunds(html) {
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((row) => [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) => plain(decode(cell[1]))))
    .filter((cells) => /^\d+$/.test(cells[0]) && cells[1])
    .map((cells) => ({ name: cells[1], company: cells[2] || '' }));
}

export function fundCodes(buffer) {
  const rows = readSheet(buffer);
  const at = rows.findIndex((row) => Object.values(row).some((value) => value.includes('ファンドコード')));
  if (at < 0) throw new Error('The fund code list has an unexpected layout');
  const column = (title) => Object.keys(rows[at]).find((name) => rows[at][name].includes(title));
  const [code, name, company] = [column('ファンドコード'), column('ファンド名称'), column('運用会社')];
  if (!name || !company) throw new Error('The fund code list has an unexpected layout');
  return rows.slice(at + 1).filter((row) => /^[0-9A-Z]{8}$/.test(row[code] || '') && row[name]).map((row) => ({ code: row[code], name: row[name], company: row[company] || '' }));
}

const WORDS = [
  ['オール・カントリー', 'All Country'], ['除く日本', 'ex Japan'], ['全世界株式', 'Global equity'], ['世界株式', 'Global equity'], ['先進国株式', 'Developed equity'],
  ['新興国株式', 'Emerging equity'], ['外国株式', 'Foreign equity'], ['米国株', 'US equity'], ['国内株式', 'Japan equity'], ['日本株', 'Japan equity'], ['インド', 'India'],
  ['ベトナム', 'Vietnam'], ['中国|チャイナ', 'China'], ['ブラジル', 'Brazil'], ['アジア', 'Asia'], ['欧州', 'Europe'], ['豪州|オーストラリア', 'Australia'],
  ['先進国債券', 'Developed bonds'], ['新興国債券', 'Emerging bonds'], ['外国債券', 'Foreign bonds'], ['国内債券|日本債券', 'Japan bonds'], ['米国債|米国国債', 'US Treasuries'],
  ['日本国債', 'Japan government bonds'], ['社債', 'Corporate bonds'], ['ハイ・?イールド', 'High yield'], ['債券|ボンド', 'Bonds'], ['REIT|リート', 'REIT'], ['バランス', 'Balanced'],
  ['日経平均|日経225', 'Nikkei 225'], ['ダウ', 'Dow Jones'], ['ナスダック', 'NASDAQ'], ['半導体', 'Semiconductor'], ['AI', 'AI'], ['ロボ', 'Robotics'], ['テクノロジー', 'Technology'],
  ['ヘルスケア|医療|バイオ', 'Health care'], ['エネルギー', 'Energy'], ['インフラ', 'Infrastructure'], ['資源', 'Resources'], ['ゴールド|金ファンド', 'Gold'], ['高配当|好配当', 'High dividend'],
  ['成長株|グロース', 'Growth'], ['バリュー|割安', 'Value'], ['小型株', 'Small cap'], ['インデックス', 'Index'], ['為替ヘッジあり', 'Currency hedged'], ['為替ヘッジなし', 'Not hedged'],
  ['毎月(?:分配|決算)', 'Monthly payout'], ['サイバー', 'Cybersecurity'], ['イノベーション', 'Innovation'], ['ウォーター|水関連', 'Water'], ['プラチナ', 'Platinum'],
  ['グローバル|世界', 'Global'], ['米国|アメリカ', 'US'], ['日本|ジャパン|国内', 'Japan'], ['新興国|エマージング', 'Emerging markets'], ['先進国', 'Developed markets'], ['株', 'Equity'],
].map(([pattern, word]) => [new RegExp(pattern), word]);

// English words for a Japanese fund name, so it can be found and recognised without reading Japanese.
export function hintOf(name) {
  let rest = plain(name);
  const found = [];
  for (const [pattern, word] of WORDS) {
    const position = plain(name).search(pattern);
    if (!pattern.test(rest)) continue;
    rest = rest.replace(new RegExp(pattern, 'g'), ' ');
    if (!found.some((item) => item.word === word)) found.push({ position, word });
  }
  return found.sort((a, b) => a.position - b.position).map((item) => item.word).join(', ');
}

/**
 * Joins what Moomoo offers with the official code of each fund. Funds of Mitsubishi UFJ are priced automatically; the
 * other companies do not offer their prices to outside programs, so those rely on prices the user adds.
 */
export function japaneseFunds({ offered, codes, priced }) {
  // Two companies can use the same fund name, so the company has to match as well.
  const id = (row) => `${key(row.name)}|${key(row.company)}`;
  const byName = new Map(codes.map((row) => [id(row), row.code]));
  const automatic = new Map(priced.map((row, index) => [key(row.name), { ...row, index }]));
  return offered.map((fund) => {
    const { name } = fund;
    const match = /三菱UFJ/.test(fund.company) ? automatic.get(key(name)) : undefined;
    const code = match?.code || byName.get(id(fund));
    return {
      symbol: code || `MF${crypto.createHash('sha256').update(id(fund)).digest('hex').slice(0, 6).toUpperCase()}`,
      coded: Boolean(code),
      name,
      hint: hintOf(name),
      provider: match ? 'mufg' : 'manual',
      // The ten largest come before the funds of other countries.
      rank: !match ? 900_000 : match.index < 10 ? 60 + match.index : 200 + match.index,
    };
  });
}

const iso = (date) => `${String(date).slice(0, 4)}-${String(date).slice(4, 6)}-${String(date).slice(6, 8)}`;
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * The public fund API of Mitsubishi UFJ Asset Management. It answers for one day at a time, so a new fund first gets every
 * day around the purchase and of the last three months, and one day a week in between. `fill` completes the rest later.
 */
export function mufg(request, { pace = 4 } = {}) {
  const empty = new Set();
  const newest = new Map();

  async function ask(path) {
    const body = await request(`${MUFG}/${path}`, { timeout: 60_000 });
    if (Number(body?.result?.status) === 404) return [];
    if (!Array.isArray(body?.datasets)) throw new Error('The Mitsubishi UFJ fund service sent no data');
    return body.datasets.filter((row) => Number(row.nav) > 0 && /^\d{8}$/.test(row.base_date));
  }
  const point = (row) => ({ date: iso(row.base_date), close: Number(row.nav) / FUND_UNITS });

  async function on(code, date) {
    if (empty.has(`${code}|${date}`)) return null;
    const [row] = await ask(`fund_information_date/association_fund_cd/${code}/base_date/${date.replaceAll('-', '')}`);
    if (row) return point(row);
    if (empty.size > 20_000) empty.clear();
    // The value of a recent day may still be published later.
    if (date < addDays(dateIn('Asia/Tokyo'), -3)) empty.add(`${code}|${date}`);
    return null;
  }

  async function latest(code) {
    const cached = newest.get(code);
    if (cached && Date.now() - cached.at < LATEST_FOR) return cached.point;
    const [row] = await ask(`fund_information_latest/association_fund_cd/${code}`);
    if (!row) throw new Error(`Mitsubishi UFJ has no price for ${code}`);
    newest.set(code, { at: Date.now(), point: point(row) });
    return point(row);
  }

  async function collect(code, dates) {
    const points = [];
    await pool(dates, pace, async (date) => {
      const found = await on(code, date);
      if (found) points.push(found);
    });
    return points;
  }

  return {
    on,

    async catalog() {
      const rows = await ask('fund_information_all_latest');
      return rows.sort((a, b) => Number(b.netassets) - Number(a.netassets)).map((row) => ({ code: row.association_fund_cd, name: row.fund_name }));
    },

    async daily(code, from, stored = new Set()) {
      const last = await latest(code);
      const dates = [];
      for (let date = from; date < last.date; date = addDays(date, 1)) {
        const day = weekday(date);
        if (day === 0 || day === 6 || stored.has(date)) continue;
        if (date <= addDays(from, 14) || date >= addDays(last.date, -DAILY_DAYS) || day === 5) dates.push(date);
      }
      return { points: [...(await collect(code, dates)), last], splits: [], quote: { price: last.close, asOf: last.date } };
    },

    // Some of the days `daily` left out, newest first. `before` is where the previous pass stopped.
    async fill(code, from, before, stored) {
      const dates = [];
      let date = addDays(before, -1);
      for (; date >= from && dates.length < FILL_PER_PASS; date = addDays(date, -1)) {
        if (weekday(date) % 6 && !stored.has(date)) dates.push(date);
      }
      return { points: await collect(code, dates), reached: addDays(date, 1) };
    },
  };
}
