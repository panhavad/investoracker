// Turns the text recognised in a photo of a trade into form values. It only reads what is printed: nothing is guessed
// beyond quantity x price = money, and everything it could not find is left for the user.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const USD = ['USD', 'USDT', 'USDC', 'FDUSD', 'BUSD', 'US$', '$'];
const CURRENCY = Object.fromEntries([...USD.map((unit) => [unit, 'USD']), ['HKD', 'HKD'], ['HK$', 'HKD'], ['KHR', 'KHR'], ['៛', 'KHR'], ['RIEL', 'KHR'], ['RIELS', 'KHR'], ['SGD', 'SGD'], ['S$', 'SGD'], ['AUD', 'AUD'], ['A$', 'AUD'], ['JPY', 'JPY'], ['MYR', 'MYR'], ['CAD', 'CAD']]);

const NOT_SYMBOLS = new Set(
  `ALL AM AMOUNT AND APP ASK AT AVG BID BUY BUYS BOUGHT BY CASH CLOSE CODE COIN CORP COST CSX DATE DAY DEAL DETAIL DETAILS DONE EDT EST ET ETF EXECUTED FEE FEES FILL FILLED
  FOR FROM FULL FUND GMT GTC HK HKD HKEX ICT ID INC IOC ISIN KH KHR LIMIT LOT LTD LTE MARKET MAX MIN MY NASDAQ NET NEW NO NOTE NYSE OF OFF OK ON ONE OPEN ORDER OTC OUT PAID PAIR PAY PDT PLC PM PRICE
  PST PT QTY REF RIEL ROLE SEC SELL SHARE SHARES SIDE SOLD SPOT STATUS STOCK SYMBOL TAKER MAKER TAX THE TIME TO TOTAL TRADE TYPE UNIT UNITS US USD USDC USDT FDUSD BUSD UTC VAT VIEW VIP VOL WIFI YOU YOUR`.split(/\s+/),
);
const NOT_NAMES = new Set(
  `account amount average bought brokerage buy cash charges code commission completed confirmation currency date deal details execution executed fees filled fund history holding individual investment limit market
  money name note number order orders paid price principal quantity receipt reference regular security sell settlement shares side sold spot status stock successful symbol time total trade traded trading transaction turnover type units value volume with your
  cambodia securities exchange moomoo binance fidelity netbenefits corporation company limited common class`.split(/\s+/),
);

const LABELS = [
  ['skip', /\b(?:order|reference|ref|account|acct|confirmation|transaction|trade|deal)\s*(?:no|id|number|#)\b\.?|\b(?:trigger|stop|limit|market|current|last|closing|prev\w*)\s+price\b|\bbalance\b|\bgain\b|\bp&l\b|\bprofit\b/g],
  ['fee', /\b(?:(?:transaction|trading|platform|total|broker(?:age)?)\s+)?(?:fees?|commissions?|charges?)\b|\bbrokerage\b(?!\s+account)/g],
  ['price', /\b(?:(?:avg|average|filled|fill|executed|execution|order|trade|traded|unit|share|matched|deal|buy|buying|sell|selling)\.?\s*\/?\s*)*price\b(?:\s*per\s+(?:share|unit))?|\bnav\b/g],
  ['quantity', /\b(?:(?:filled|executed|order|total|matched|trade)\s*\/?\s*)?(?:qty|quantity|shares|units|volume|vol)\b\.?/g],
  ['money', /\b(?:(?:order|trade|filled|matched)\s+)?(?:total(?:\s+(?:amount|cost|value|paid))?|turnover|net\s+amount|principal(?:\s+amount)?|consideration|trade\s+value|market\s+value|value|cost|you\s+paid|proceeds)\b/g],
  ['amount', /\b(?:(?:filled|executed|order|trade)\s*\/?\s*)?amount\b/g],
  ['quantity', /\b(?:filled|executed)\b(?!\s*(?:time|date|on|at|price|\d{4}))/g],
];

const NUMBER = /(US\$|HK\$|S\$|A\$|\$|៛|(?:USDT|USDC|USD|HKD|KHR|SGD|AUD|JPY|MYR|CAD)(?=\s?[-+]?\d))?\s?([-+]?\d[\d,]*(?:\.\d+)?)(?!\d)(?:\s?(%|៛|[A-Za-z]{2,10}\b))?/g;

const pad = (value) => String(value).padStart(2, '0');

function validDate(year, month, day) {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  return full >= 1990 && full < 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${full}-${pad(month)}-${pad(day)}` : null;
}

const DATES = [
  [/\b(20\d{2}|19\d{2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{1,2})(?!\d)/g, (m) => [validDate(+m[1], +m[2], +m[3])]],
  [/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?[\s-]+(20\d{2}|\d{2})\b/gi, (m) => [validDate(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1])]],
  [/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(20\d{2}|\d{2})\b/gi, (m) => [validDate(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2])]],
  // Day-first and month-first cannot be told apart from the digits alone, so both readings are kept.
  [/\b(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(20\d{2}|\d{2})(?![\d.])/g, (m) => [validDate(+m[3], +m[2], +m[1]), validDate(+m[3], +m[1], +m[2])]],
];
const TIME = /\b([01]?\d|2[0-3])\s?:\s?([0-5]\d)(?:\s?:\s?([0-5]\d))?(?:\.\d+)?\s*([ap]\.?m\b\.?)?/gi;
const ZONE = /\b(ET|EST|EDT|PT|PST|PDT|HKT|SGT|ICT|UTC(?:\s?[+-]\s?\d{1,2})?|GMT(?:\s?[+-]\s?\d{1,2})?)\b/;

function findPlatform(text) {
  if (/binance|\b[A-Z0-9]{2,10}\s?\/?\s?(?:USDT|FDUSD|BUSD|USDC)\b/i.test(text)) return 'binance';
  if (/fidelity|net\s?benefits|\byou bought\b|\byou sold\b/i.test(text)) return 'fidelity';
  if (/moomoo|futu/i.test(text)) return 'moomoo';
  if (/\bCSX\b|\bKHR\b|៛|\briels?\b|cambodia|acleda/i.test(text)) return 'csx';
  if (/\b\d{4,5}\.HK\b|\bHKEX\b/i.test(text)) return 'moomoo';
  return null;
}

function findWhen(lines, platform, today) {
  const dates = [];
  lines.forEach((line, index) => {
    for (const [pattern, read] of DATES) {
      for (const match of line.matchAll(pattern)) {
        const possible = [...new Set(read(match))].filter((date) => date && date <= today);
        if (!possible.length) continue;
        const context = `${index ? lines[index - 1] : ''} ${line}`.toLowerCase();
        let weight = 0;
        if (/settle|expir|deliver|statement|print/.test(line.toLowerCase())) weight -= 5;
        else if (/fill|execut|trade|deal|bought|sold|match/.test(line.toLowerCase())) weight += 4;
        else if (/date|time|order|creat|placed/.test(context)) weight += 2;
        const monthFirst = platform === 'fidelity' && possible.length > 1;
        dates.push({ date: possible[monthFirst ? 1 : 0], unsure: possible.length > 1 && !monthFirst, weight, index });
      }
    }
  });
  dates.sort((a, b) => b.weight - a.weight || a.index - b.index);
  const best = dates[0];
  const times = [];
  lines.forEach((line, index) => {
    for (const match of line.matchAll(TIME)) {
      let hour = +match[1];
      const half = match[4]?.[0].toLowerCase();
      if (half && hour <= 12) hour = (hour % 12) + (half === 'p' ? 12 : 0);
      // Phone screenshots start with the clock in the status bar.
      const alone = index === 0 && !match[3] && best?.index !== 0;
      times.push({ time: `${pad(hour)}:${match[2]}:${match[3] || '00'}`, weight: (best ? -Math.abs(index - best.index) : 0) + (match[3] ? 1.5 : 0) - (alone ? 50 : 0), zone: line.match(ZONE)?.[1] || null });
    }
  });
  times.sort((a, b) => b.weight - a.weight);
  const time = times[0]?.weight > -4 ? times[0] : null;
  return { date: best?.date ?? null, dateUnsure: best?.unsure ?? false, time: time?.time ?? null, zone: time?.zone ?? null, days: new Set(dates.filter((item) => item.weight > -5).map((item) => item.date)).size };
}

function numbersIn(line) {
  return [...line.matchAll(NUMBER)]
    .map((match) => {
      const unit = (match[1] || match[3] || '').toUpperCase();
      return { value: Math.abs(Number(match[2].replace(/,/g, ''))), unit, currency: CURRENCY[unit] || null, index: match.index };
    })
    .filter((item) => Number.isFinite(item.value) && item.unit !== '%');
}

function labelsIn(line) {
  let rest = line.toLowerCase();
  const found = [];
  for (const [name, pattern] of LABELS) {
    rest = rest.replace(pattern, (match, ...args) => {
      const index = args.find((arg) => typeof arg === 'number');
      if (match.trim()) found.push({ name, index, end: index + match.length });
      return ' '.repeat(match.length);
    });
  }
  // "Filled / Amount" and similar pairs name one value twice.
  return found.sort((a, b) => a.index - b.index).filter((label, i, all) => !i || !/^[\s/|.]*$/.test(rest.slice(all[i - 1].end, label.index)) || !/[/|]/.test(line.slice(all[i - 1].end, label.index)));
}

function findValues(lines) {
  const values = {};
  const keep = (name, number) => {
    if (name !== 'skip' && number && !values[name]) values[name] = number;
  };
  lines.forEach((line, index) => {
    const labels = labelsIn(line);
    if (!labels.length) return;
    const numbers = numbersIn(line);
    const after = numbers.filter((number) => number.index >= labels[0].end - 1);
    if (after.length) {
      labels.forEach((label, i) => {
        const until = labels[i + 1]?.index ?? Infinity;
        keep(label.name, after.find((number) => number.index >= label.end - 1 && number.index < until));
      });
      return;
    }
    for (const next of [lines[index + 1], lines[index + 2]]) {
      if (next === undefined || labelsIn(next).length) break;
      const below = numbersIn(next);
      if (!below.length) continue;
      if (below.length === labels.length) labels.forEach((label, i) => keep(label.name, below[i]));
      else if (labels.length === 1) keep(labels[0].name, below[0]);
      break;
    }
  });
  return values;
}

const close = (a, b, tolerance = 0.01) => Math.abs(a - b) <= Math.max(Math.abs(b) * tolerance, 0.011);

function solve(values, lines) {
  let quantity = values.quantity?.value ?? null;
  let price = values.price?.value ?? null;
  let money = values.money?.value ?? null;
  const { amount } = values;
  if (amount) {
    if (amount.currency) money = money === null || (quantity && price && !close(quantity * price, money)) ? amount.value : money;
    else if (quantity === null && !(price && money && !close(amount.value * price, money))) {
      if (price && !money && amount.value > price * 1e6) money = amount.value;
      else quantity = amount.value;
    } else if (money === null) money = amount.value;
  }

  // One line such as "Bought 10 AAPL @ 150.25".
  const sentence = lines.join('\n').match(/\b(?:bought|buy|sold|sell)\s+([\d.,]+)\s*(?:shares?\s*)?(?:of\s+)?[A-Z.]{0,6}\s*(?:@|at)\s*(?:US\$|HK\$|\$)?\s?([\d.,]*\d)/i);
  if (sentence) {
    quantity ??= Number(sentence[1].replace(/,/g, ''));
    price ??= Number(sentence[2].replace(/,/g, ''));
  }

  const disagree = quantity && price && money && !close(quantity * price, money, 0.02);
  if (disagree || [quantity, price, money].filter(Boolean).length < 2) {
    // Look for three printed numbers that multiply up exactly; this rescues tables whose labels were misread.
    const all = [...new Set(lines.flatMap(numbersIn).map((item) => item.value))].filter((value) => value > 0).slice(0, 40);
    const triples = [];
    for (const a of all) for (const b of all) for (const c of all) if (a !== b && b !== c && a !== c && a !== 1 && b !== 1 && Math.abs(a * b - c) <= Math.max(c * 0.0005, 0.011)) triples.push([a, b, c]);
    const known = [quantity, price, money].filter(Boolean);
    const agreeing = triples.filter((triple) => known.some((value) => triple.includes(value)));
    const products = new Set(agreeing.map((triple) => triple[2]));
    if (products.size === 1 && agreeing.length === 2) {
      const [a, b, c] = agreeing[0];
      money = c;
      if (quantity === a || price === b) [quantity, price] = [a, b];
      else if (quantity === b || price === a) [quantity, price] = [b, a];
    }
  }
  const unsure = Boolean(quantity && price && money && !close(quantity * price, money, 0.02));
  if (quantity && price && !money) money = Number((quantity * price).toFixed(2));
  if (!quantity && price && money) quantity = Number((money / price).toFixed(8));
  return { quantity: quantity || null, price: price || null, money: money || null, unsure };
}

function findSymbols(lines) {
  const scores = new Map();
  const add = (symbol, points) => symbol && !NOT_SYMBOLS.has(symbol) && /[A-Z]|\.HK$/.test(symbol) && scores.set(symbol, (scores.get(symbol) || 0) + points);
  lines.forEach((line, index) => {
    for (const m of line.matchAll(/\b([A-Z0-9]{2,10}?)\s?[/-]\s?(?:USDT|FDUSD|BUSD|USDC|USD)\b|\b([A-Z0-9]{2,10}?)(?:USDT|FDUSD|BUSD)\b/g)) add(m[1] || m[2], 9);
    for (const m of line.matchAll(/\b0?(\d{4,5})\s?\.\s?HK\b|\bHK(?:EX)?\s?[:.]?\s?0?(\d{4,5})\b/g)) add(`${String(Number(m[1] || m[2])).padStart(4, '0')}.HK`, 9);
    for (const m of line.matchAll(/\b(?:symbol|ticker|stock\s*code|stock|code|security|pair|asset|coin|instrument)\b\s*[:|]?\s*([A-Z][A-Z.]{0,6})\b/gi)) if (m[1] === m[1].toUpperCase()) add(m[1], 6);
    for (const m of line.matchAll(/\(([A-Z][A-Z.]{0,5})\)|\b(?:NASDAQ|NYSE|CSX|AMEX)\s?[:.]\s?([A-Z][A-Z.]{0,5})\b|\b([A-Z]{1,5})\.US\b/g)) add(m[1] || m[2] || m[3], 6);
    for (const m of line.matchAll(/\b(?:bought|buy|sold|sell)\s+(?:[\d.,]+\s+(?:shares?\s+)?(?:of\s+)?)?([A-Z][A-Z.]{1,5})\b/gi)) if (m[1] === m[1].toUpperCase()) add(m[1], 4);
    for (const m of line.matchAll(/(?<![\w.])([A-Z]{2,5}(?:\.[A-Z])?)(?![\w])/g)) add(m[1], index < lines.length / 3 ? 2 : 1);
  });
  return [...scores].sort((a, b) => b[1] - a[1]).map(([symbol, score]) => ({ symbol, score }));
}

export function readTrade(content, { today }) {
  const lines = content
    .replace(/[០-៩]/g, (digit) => String(digit.charCodeAt(0) - 0x17e0))
    .replace(/[—–−]/g, '-')
    .replace(/(\d)\s?\.\s(?=\d)/g, '$1.')
    .replace(/(\d),\s(?=\d{3}\b)/g, '$1,')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => /[\p{L}\d]/u.test(line));
  const text = lines.join('\n');
  const platform = findPlatform(text);
  const when = findWhen(lines, platform, today);

  const plain = lines.map((line) => DATES.reduce((rest, [pattern]) => rest.replace(pattern, ' '), line).replace(TIME, ' '));
  const values = findValues(plain);
  const { quantity, price, money, unsure } = solve(values, plain);

  const buys = [...text.matchAll(/\b(?:buy|bought|purchased?|subscri\w+)\b/gi)];
  const sells = [...text.matchAll(/\b(?:sell|sold|redeem\w*|redemption|withdraw\w*)\b/gi)];
  const side = !buys.length && !sells.length ? null : !sells.length || buys[0]?.index < sells[0].index ? 'BUY' : 'WITHDRAW';

  const currency = [values.money, values.amount, values.price].map((item) => item?.currency).find(Boolean) || (platform === 'csx' ? 'KHR' : null);
  const fee = values.fee && (!values.fee.unit || values.fee.currency) ? values.fee.value : null;
  const words = [...new Set(plain.flatMap((line) => line.match(/[\p{L}\d]{4,}/gu) || []))].filter((word) => /\p{L}/u.test(word) && !NOT_NAMES.has(word.toLowerCase()));

  return {
    platform,
    type: side,
    date: when.date,
    dateUnsure: when.dateUnsure,
    time: when.time,
    zone: when.zone,
    quantity,
    price,
    money,
    fee,
    feeUnit: values.fee && !values.fee.currency && values.fee.unit && values.fee.value ? values.fee.unit : null,
    currency,
    unsure,
    several: buys.length + sells.length > 1 && when.days > 1,
    symbols: findSymbols(lines),
    words: words.slice(0, 12),
  };
}

export const found = (read) => ['date', 'time', 'quantity', 'money'].filter((key) => read[key] !== null).length + (read.symbols[0]?.score >= 4 ? 1 : 0);

/**
 * Chooses the investment the photo is about from what the server found for its symbols and words.
 * Returns { instrument } when it is clear, otherwise { query, platform } to prefill the search.
 */
export function chooseInstrument(read, matches, { platform = null, held = [] } = {}) {
  const wanted = read.platform || platform;
  const points = new Map(read.symbols.map(({ symbol, score }) => [symbol, score]));
  const ranked = matches
    .map((item) => {
      const name = item.name.toLowerCase().match(/[\p{L}\d]{4,}/gu) || [];
      const named = read.words.filter((word) => name.includes(word.toLowerCase())).length;
      let score = (points.get(item.symbol) || 0) + (named && name[0] && read.words.some((word) => word.toLowerCase() === name[0]) ? 3 + named : 0);
      if (score && wanted) score += item.platform === wanted ? 3 : -8;
      if (score && item.rank <= 200) score += 1;
      if (score && held.includes(item.id)) score += 2;
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.rank - b.item.rank);
  const best = ranked[0];
  const rival = ranked.find((entry) => entry.item.id !== best.item.id && entry.score >= best.score - 1);
  if (best && best.score >= 5 && !rival) return { instrument: best.item };
  return { platform: best && best.score >= 5 && !wanted ? null : wanted, query: best?.item.symbol || read.symbols.find((item) => item.score >= 6)?.symbol || '' };
}
