// Turns the text recognised in a photo of a trade into form values. It only reads what is printed: nothing is guessed
// beyond quantity x price = money, and everything it could not find is left for the user.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const USD = ['USD', 'USDT', 'USDC', 'FDUSD', 'BUSD', 'US$', '$'];
const CURRENCY = Object.fromEntries([...USD.map((unit) => [unit, 'USD']), ['HKD', 'HKD'], ['HK$', 'HKD'], ['KHR', 'KHR'], ['៛', 'KHR'], ['RIEL', 'KHR'], ['RIELS', 'KHR'], ['SGD', 'SGD'], ['S$', 'SGD'], ['AUD', 'AUD'], ['A$', 'AUD'], ['JPY', 'JPY'], ['YEN', 'JPY'], ['\u00a5', 'JPY'], ['JP\u00a5', 'JPY'], ['\uffe5', 'JPY'], ['\u5186', 'JPY'], ['MYR', 'MYR'], ['CAD', 'CAD']]);

const NOT_SYMBOLS = new Set(
  `ALL AM AMOUNT AND APP ASK AT AVG BID BUY BUYS BOUGHT BY CASH CLOSE CODE COIN CORP COST CSX DATE DAY DEAL DETAIL DETAILS DONE EDT EST ET ETF EXECUTED FEE FEES FILL FILLED
  FOR FROM FULL FUND GMT GTC HK HKD HKEX ICT ID INC IOC ISIN JP JPX JPY KH KHR LIMIT LOT LTD LTE MARKET MAX MIN MY NASDAQ NET NEW NO NOTE NYSE OF OFF OK ON ONE OPEN ORDER OTC OUT PAID PAIR PAY PDT PLC PM PRICE
  PST PT QTY REF RIEL ROLE SEC SELL SHARE SHARES SIDE SOLD SPOT STATUS STOCK SYMBOL TAKER MAKER TAX THE TIME TO TOTAL TRADE TSE TYPE UNIT UNITS US YEN USD USDC USDT FDUSD BUSD UTC VAT VIEW VIP VOL WIFI YOU YOUR`.split(/\s+/),
);
const NOT_NAMES = new Set(
  `account amount average bought brokerage buy cash charges code commission completed confirmation currency date deal details execution executed fees filled fund history holding individual investment limit market
  money name note number order orders paid price principal quantity receipt reference regular security sell settlement shares side sold spot status stock successful symbol time total trade traded trading transaction turnover type units value volume with your
  cambodia securities exchange moomoo binance fidelity netbenefits corporation company limited common class`.split(/\s+/),
);

const LABELS = [
  // CSX broker applications call the number of shares held "Current Security".
  ['quantity', /\bcurrent\s+securit(?:y|ies)\b|\bsecurit(?:y|ies)\s+(?:balance|quantity|qty|held)\b|\b(?:no|number)\.?\s*of\s+(?:shares|securities)\b/g],
  ['skip', /\b(?:order|reference|ref|account|acct|confirmation|transaction|trade|deal)\s*(?:no|id|number|#)\b\.?|\b(?:trigger|stop|limit|market|current|last|closing|prev\w*)\s+price\b|\bbalance\b|\b(?:un)?reali[sz]ed(?:\s+(?:gain|loss|p&l|p\/l))?|\bgain(?:\s*\/\s*loss)?\b|\bp\s?[&\/]\s?l\b|\bprofit(?:\s*(?:\/|and)\s*loss)?\b|\b(?:market|current|today'?s?)\s+value\b|\b(?:day|daily|today'?s?)\s+change\b|\bchange\b|\breturn\b|\bavailable(?:\s+securit(?:y|ies))?\b|\bsellable\b|\bpending\b|\bweight\b/g],
  ['fee', /\b(?:(?:transaction|trading|platform|total|broker(?:age)?)\s+)?(?:fees?|commissions?|charges?)\b|\bbrokerage\b(?!\s+account)/g],
  ['price', /\b(?:(?:avg|average|filled|fill|executed|execution|order|trade|traded|unit|share|matched|deal|buy|buying|sell|selling|purchase|cost)\.?\s*\/?\s*)*price\b(?:\s*per\s+(?:share|unit))?|\bnav\b|\b(?:avg|average|unit)\.?\s+cost(?:\s+basis)?\b|\bcost\s+(?:basis\s+)?per\s+(?:share|unit)\b/g],
  ['quantity', /\b(?:(?:filled|executed|order|total|matched|trade)\s*\/?\s*)?(?:qty|quantity|shares|units|volume|vol)\b\.?/g],
  ['money', /\b(?:(?:order|trade|filled|matched)\s+)?(?:total(?:\s+(?:amount|cost|value|paid))?|turnover|net\s+amount|principal(?:\s+amount)?|consideration|(?:trade|purchase)\s+value|invested(?:\s+amount)?|cost\s+basis|value|cost|you\s+paid|proceeds)\b/g],
  ['amount', /\b(?:(?:filled|executed|order|trade)\s*\/?\s*)?amount\b/g],
  ['quantity', /\b(?:filled|executed)\b(?!\s*(?:time|date|on|at|price|\d{4}))/g],
];

const NUMBER = /(US\$|HK\$|S\$|A\$|\$|(?:JP)?[\u00a5\uffe5]|៛|(?:USDT|USDC|USD|HKD|KHR|SGD|AUD|JPY|MYR|CAD)(?=\s?[-+]?\d))?\s?([-+]?\d[\d,]*(?:\.\d+)?)(?!\d)(?:\s?(%|\u5186|៛|[A-Za-z]{2,10}\b))?/g;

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
  if (/\b\d{4,5}\.HK\b|\bHKEX\b|\b\d{3}[0-9A-Z]\s?\.\s?(?:T|JP)\b|\bJP\.\d{3}[0-9A-Z]\b|\bTSE\b/.test(text)) return 'moomoo';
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

// A decimal point is the easiest thing to lose in a photo. "04" can only have been 0.4, and "73,21733" only 73,217.33.
function toValue(digits) {
  if (/^0\d+$/.test(digits)) return Number(`0.${digits.slice(1)}`);
  const lost = digits.match(/^(\d{1,3}(?:,\d{3})*,\d{3})(\d+)$/);
  return Number((lost ? `${lost[1]}.${lost[2]}` : digits).replace(/,/g, ''));
}

// Tokyo codes have four characters: 7203.T, JP.7203, 130A.T, or the bare code in front of the company name.
const TOKYO = /\bJP\s?\.\s?(\d{3}[0-9A-Z])\b|(?<![\w.,])(\d{3}[0-9A-Z])\s?\.\s?(?:T|JP)\b|\b(?:TSE|JPX)\s?:?\s?(\d{3}[0-9A-Z])\b/g;
const TOKYO_BARE = /^(\d{4}|\d{3}[A-Z])\s+(?=\p{L}{3})|\((\d{4}|\d{3}[A-Z])\)/u;
const tokyoIn = (line) => [...line.matchAll(TOKYO)].map((match) => `${match[1] || match[2] || match[3]}.T`);
const bareTokyoIn = (line) => {
  const match = line.match(TOKYO_BARE);
  return match && `${match[1] || match[2]}.T`;
};

function numbersIn(line) {
  return [...line.matchAll(NUMBER)]
    .map((match) => {
      const unit = (match[1] || match[3] || '').toUpperCase();
      return { value: toValue(match[2].replace(/^[-+]/, '')), unit, currency: CURRENCY[unit] || null, percent: unit === '%', index: match.index, end: match.index + match[0].length };
    })
    .filter((item) => Number.isFinite(item.value));
}
const amountsIn = (line) => numbersIn(line).filter((item) => !item.percent);

function labelsIn(line, everyLabel = false) {
  let rest = line.toLowerCase();
  const found = [];
  for (const [name, pattern] of LABELS) {
    rest = rest.replace(pattern, (match, ...args) => {
      const index = args.find((arg) => typeof arg === 'number');
      if (match.trim()) found.push({ name, index, end: index + match.length });
      return ' '.repeat(match.length);
    });
  }
  found.sort((a, b) => a.index - b.index);
  if (everyLabel) return found;
  // "Filled / Amount" and similar pairs name one value twice.
  return found.filter((label, i, all) => !i || !/^[\s/|.]*$/.test(rest.slice(all[i - 1].end, label.index)) || !/[/|]/.test(line.slice(all[i - 1].end, label.index)));
}

function findValues(lines) {
  const values = {};
  const keep = (name, number) => {
    // A fee printed as an amount is what was really charged, so it wins over a fee printed as a percentage.
    if (name !== 'skip' && number && (!values[name] || (values[name].percent && !number.percent))) values[name] = number;
  };
  lines.forEach((line, index) => {
    const labels = labelsIn(line);
    if (!labels.length) return;
    const numbers = amountsIn(line);
    let rateOnly = false;
    labels.forEach((label, i) => {
      const inside = (number) => number.index >= label.end - 1 && number.index < (labels[i + 1]?.index ?? Infinity);
      const rate = label.name === 'fee' && !numbers.some(inside) && numbersIn(line).find((number) => number.percent && inside(number));
      if (rate) keep('fee', rate);
      rateOnly ||= Boolean(rate) && labels.length === 1;
    });
    if (rateOnly) return;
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
      const below = amountsIn(next);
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
  // US shares bought with yen show the price in dollars and the money in yen, which cannot be compared.
  const paid = values.money || (values.amount?.currency ? values.amount : null);
  if (paid?.currency && values.price?.currency && paid.currency !== values.price.currency) {
    return { quantity: values.quantity?.value || (values.amount && values.amount !== paid ? values.amount.value : null), price: null, money: paid.value, unsure: false, calculated: null };
  }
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
    const all = [...new Set(lines.flatMap(amountsIn).map((item) => item.value))].filter((value) => value > 0).slice(0, 40);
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
  const calculated = quantity && price && !money ? 'money' : !quantity && price && money ? 'quantity' : null;
  if (quantity && price && !money) money = Number((quantity * price).toFixed(2));
  if (!quantity && price && money) quantity = Number((money / price).toFixed(8));
  return { quantity: quantity || null, price: price || null, money: money || null, unsure, calculated };
}

function findSymbols(lines, yen) {
  const scores = new Map();
  const add = (symbol, points) => symbol && !NOT_SYMBOLS.has(symbol) && /[A-Z]|\.HK$/.test(symbol) && scores.set(symbol, (scores.get(symbol) || 0) + points);
  lines.forEach((line, index) => {
    for (const m of line.matchAll(/\b([A-Z0-9]{2,10}?)\s?[/-]\s?(?:USDT|FDUSD|BUSD|USDC|USD)\b|\b([A-Z0-9]{2,10}?)(?:USDT|FDUSD|BUSD)\b/g)) add(m[1] || m[2], 9);
    tokyoIn(line).forEach((symbol) => add(symbol, 9));
    if (yen && bareTokyoIn(withoutDates(line).trim())) add(bareTokyoIn(withoutDates(line).trim()), 6);
    for (const m of line.matchAll(/\b0?(\d{4,5})\s?\.\s?HK\b|\bHK(?:EX)?\s?[:.]?\s?0?(\d{4,5})\b/g)) add(`${String(Number(m[1] || m[2])).padStart(4, '0')}.HK`, 9);
    for (const m of line.matchAll(/\b(?:symbol|ticker|stock\s*code|stock|code|security|pair|asset|coin|instrument)\b\s*[:|]?\s*([A-Z][A-Z.]{0,6})\b/gi)) if (m[1] === m[1].toUpperCase()) add(m[1], 6);
    for (const m of line.matchAll(/\(([A-Z][A-Z.]{0,5})\)|\b(?:NASDAQ|NYSE|CSX|AMEX)\s?[:.]\s?([A-Z][A-Z.]{0,5})\b|\b([A-Z]{1,5})\.US\b/g)) add(m[1] || m[2] || m[3], 6);
    for (const m of line.matchAll(/\b(?:bought|buy|sold|sell)\s+(?:[\d.,]+\s+(?:shares?\s+)?(?:of\s+)?)?([A-Z][A-Z.]{1,5})\b/gi)) if (m[1] === m[1].toUpperCase()) add(m[1], 4);
    for (const m of line.matchAll(/(?<![\w.])([A-Z]{2,5}(?:\.[A-Z])?)(?![\w])/g)) add(m[1], index < lines.length / 3 ? 2 : 1);
  });
  return [...scores].sort((a, b) => b[1] - a[1]).map(([symbol, score]) => ({ symbol, score }));
}

const toLines = (content) =>
  content
    .replace(/[\u17e0-\u17e9]/g, (digit) => String(digit.charCodeAt(0) - 0x17e0))
    .replace(/[\u2014\u2013\u2212]/g, '-')
    .replace(/(\d)\s?\.\s(?=\d)/g, '$1.')
    .replace(/(\d),\s(?=\d{3}\b)/g, '$1,')
    .split(/\r?\n/)
    .map((line) => line.replace(/\t/g, '    ').trimEnd())
    .filter((line) => /[\p{L}\d]/u.test(line));
const collapse = (line) => line.replace(/\s+/g, ' ').trim();
// Keeps the length, so positions within a line still say which column something is in.
const withoutDates = (line) => [...DATES.map(([pattern]) => pattern), TIME].reduce((rest, pattern) => rest.replace(pattern, (match) => ' '.repeat(match.length)), line);

export const readTrade = (content, { today }) => readLines(toLines(content), { today });

function readLines(raw, { today, platform: page = null, columns = null, known = null }) {
  const lines = raw.map(collapse);
  const text = lines.join('\n');
  const platform = page || findPlatform(text);
  const when = findWhen(lines, platform, today);

  // A code is not a quantity.
  const plain = lines.map((line) => collapse(withoutDates(line).replace(TOKYO, ' ').replace(TOKYO_BARE, (match) => (known?.has(bareTokyoIn(line)) || /[\u00a5\uffe5\u5186]|\bJPY\b/.test(text) ? ' ' : match))));
  const values = { ...findValues(plain) };
  if (columns) for (const [name, number] of Object.entries(valuesInColumns(raw, columns))) values[name] ??= number;
  const { quantity, price, money, unsure, calculated } = solve(values, plain);
  const buys = [...text.matchAll(/\b(?:buy|bought|purchased?|subscri\w+)\b/gi)];
  const sells = [...text.matchAll(/\b(?:sell|sold|redeem\w*|redemption|withdraw\w*)\b/gi)];
  const side = !buys.length && !sells.length ? null : !sells.length || buys[0]?.index < sells[0].index ? 'BUY' : 'WITHDRAW';

  const currency = [values.money, values.amount, values.price].map((item) => item?.currency).find(Boolean) || (platform === 'csx' ? 'KHR' : null);
  const charged = values.fee && !values.fee.percent ? values.fee : null;
  const fee = charged && (!charged.unit || charged.currency) ? charged.value : null;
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
    feePercent: values.fee?.percent ? values.fee.value : null,
    feeUnit: charged && !charged.currency && charged.unit && charged.value ? charged.unit : null,
    feeAmount: charged?.value ?? null,
    currency,
    unsure,
    calculated,
    several: buys.length + sells.length > 1 && when.days > 1,
    symbols: findSymbols(lines, currency === 'JPY' || /[\u00a5\uffe5\u5186]|\bJPY\b|\bTSE\b/.test(text)),
    words: words.slice(0, 30),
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

// --- Several trades in one photo -------------------------------------------------------------------------------------

function cellsIn(line) {
  return [...line.matchAll(/\S+(?: \S+)*/g)].map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
}

const distance = (a, b) => (a.start < b.end && b.start < a.end ? 0 : Math.min(Math.abs(a.start - b.end), Math.abs(b.start - a.end)));
const nearest = (item, list) => list.reduce((best, other) => (!best || distance(item, other) < distance(item, best) ? other : best), null);

// Headings such as "Current" above "Security" belong together.
function joinCells(upper, lower) {
  const joined = upper.map((cell) => ({ ...cell }));
  for (const cell of lower) {
    const above = nearest(cell, joined);
    if (above && distance(cell, above) <= 2) Object.assign(above, { text: `${above.text} ${cell.text}`, start: Math.min(above.start, cell.start), end: Math.max(above.end, cell.end) });
    else joined.push({ ...cell });
  }
  return joined.sort((a, b) => a.start - b.start);
}

// Headings are small and pale, so their last letters are often lost in a photo.
const mend = (text) =>
  text
    .replace(/\b(?:Pri|Pric|Prlce)\b/g, 'Price')
    .replace(/\b(?:Securit|Securlty|Secunty)\b/g, 'Security')
    .replace(/\b(?:Quantit|Quantlty)\b/g, 'Quantity')
    .replace(/\b(?:Averag|Averaqe)\b/g, 'Average');

function columnsFrom(cells) {
  return cells.map((cell) => ({ ...cell, text: mend(cell.text) })).flatMap((cell) => {
    const labels = labelsIn(cell.text, true);
    if (!labels.length) return [{ names: [], start: cell.start, end: cell.end }];
    const groups = [];
    for (const label of labels) {
      const last = groups[groups.length - 1];
      const between = last && cell.text.slice(last.end, label.index);
      if (last && /^\s*\/\s*$/.test(between)) Object.assign(last, { labels: [...last.labels, label], end: label.end });
      else groups.push({ labels: [label], start: label.index, end: label.end });
    }
    return groups.map((group) => {
      // "Price/Cost" shows today's price above the price that was paid.
      const cost = group.labels.length > 1 && group.labels.some((label) => /cost/i.test(cell.text.slice(label.index, label.end)));
      const names = group.labels.map((label) => (!cost || !['price', 'money'].includes(label.name) ? label.name : /cost/i.test(cell.text.slice(label.index, label.end)) ? 'price' : 'skip'));
      return groups.length > 1 ? { names, start: cell.start + group.start, end: cell.start + group.end } : { names, start: cell.start, end: cell.end };
    });
  });
}

function findColumns(raw) {
  let best = null;
  const consider = (cells, first, last) => {
    const columns = columnsFrom(cells);
    const names = columns.flatMap((column) => column.names);
    const useful = new Set(names.filter((name) => ['quantity', 'price', 'money', 'amount'].includes(name))).size;
    if (useful >= 2 && names.some((name) => name === 'quantity' || name === 'amount') && (!best || useful > best.useful)) best = { columns, useful, first, last };
  };
  const hasNumber = (line) => /(?:^|\s)[-+]?\d[\d.,]*%?(?=\s|$)/.test(line);
  raw.forEach((line, index) => {
    if (hasNumber(line)) return;
    consider(cellsIn(line), index, index);
    if (index + 1 < raw.length && !hasNumber(raw[index + 1])) consider(joinCells(cellsIn(line), cellsIn(raw[index + 1])), index, index + 1);
  });
  return best;
}

const CODES = /\b[A-Z0-9]{2,10}\s?\/?\s?(?:USDT|FDUSD|BUSD|USDC)\b|\b\d{4,5}\s?\.\s?HK\b|\bJP\s?\.\s?\d{3}[0-9A-Z]\b|(?<![\w.,])\d{3}[0-9A-Z]\s?\.\s?(?:T|JP)\b|\b(?:TSE|JPX)\s?:?\s?\d{3}[0-9A-Z]\b/g;

function valuesInColumns(raw, columns) {
  const lists = new Map(columns.map((column) => [column, []]));
  const rows = raw.map((line) => numbersIn(withoutDates(line).replace(CODES, (match) => ' '.repeat(match.length))).map((number) => ({ ...number, start: number.index }))).filter((row) => row.length);
  const labelled = columns.filter((column) => column.names.length);
  for (const row of rows) {
    if (row.length === labelled.length) row.forEach((number, index) => lists.get(labelled[index]).push(number));
    else for (const number of row) lists.get(nearest(number, columns)).push(number);
  }
  const values = {};
  for (const [column, numbers] of lists) {
    const amounts = numbers.filter((number) => !number.percent);
    column.names.forEach((name, index) => {
      const number = amounts[index] || (name === 'fee' ? numbers[0] : null);
      if (name !== 'skip' && number) values[name] ??= number;
    });
  }
  return values;
}

// The investment a line is about, or null. `known` are the investments the server found for the words in the photo.
function namedIn(line, usable) {
  const words = new Set(line.toLowerCase().match(/[\p{L}\d]{3,}/gu) || []);
  let best = null;
  for (const item of usable) {
    const name = [...new Set(item.name.toLowerCase().match(/[\p{L}\d]{3,}/gu) || [])].filter((word) => !NOT_NAMES.has(word));
    if (!name.length || name[0].length < 4 || !words.has(name[0])) continue;
    const shared = name.filter((word) => words.has(word)).length;
    const score = shared + shared / name.length + (item.rank <= 200 ? 0.01 : 0);
    if (!best || score > best.score) best = { symbol: item.symbol, score, tie: false };
    else if (score === best.score && item.symbol !== best.symbol) best.tie = true;
  }
  return best && !best.tie ? best.symbol : null;
}

function anchorIn(line, known, usable) {
  const sided = /\b(?:buy|bought|sell|sold)\b/i.test(line);
  const label = labelsIn(line)[0];
  if (label && !sided && label.index === 0 && label.name !== 'quantity') return null;
  const pair = [...line.matchAll(/\b([A-Z0-9]*[A-Z][A-Z0-9]*?)\s?[/-]?\s?(?:USDT|FDUSD|BUSD|USDC)\b/g)].find((match) => match[1].length > 1 && !/\d\s$/.test(line.slice(0, match.index)));
  if (pair) return pair[1];
  const [tokyo] = tokyoIn(line);
  if (tokyo) return tokyo;
  const bare = bareTokyoIn(line);
  if (bare && known.has(bare)) return bare;
  const hongKong = line.match(/\b0?(\d{4,5})\s?\.\s?HK\b/);
  if (hongKong) return `${String(Number(hongKong[1])).padStart(4, '0')}.HK`;
  for (const match of line.matchAll(/(?<![\w.])([A-Z][A-Z0-9]{0,5}(?:\.[A-Z])?)(?![\w])/g)) {
    const item = known.get(match[1]);
    if (!item || NOT_SYMBOLS.has(match[1]) || (!sided && /\d\s?$/.test(line.slice(0, match.index)))) continue;
    const first = item.name.toLowerCase().match(/[\p{L}\d]{4,}/u)?.[0];
    if (match[1].length > 1 || (first && line.toLowerCase().includes(first))) return match[1];
  }
  return namedIn(line, usable);
}

/**
 * Splits a photo of an order history or a list of holdings into its trades. Returns an array of
 * { read, instrument, candidates }, or an empty array when the photo shows at most one trade.
 */
export function readTrades(content, matches, { today, platform = null, held = [] }) {
  const raw = toLines(content);
  const lines = raw.map(collapse);
  const page = findPlatform(lines.join('\n')) || platform;
  const usable = matches.filter((item) => !page || item.platform === page).sort((a, b) => a.rank - b.rank);
  const known = new Map();
  for (const item of usable) if (!known.has(item.symbol)) known.set(item.symbol, item);

  const anchors = lines.map((line, index) => ({ index, symbol: anchorIn(line, known, usable) })).filter((anchor) => anchor.symbol);
  if (anchors.length < 2) return [];
  const header = findColumns(raw.slice(0, anchors[0].index)) || findColumns(raw);
  const shared = readLines(raw.slice(0, anchors[0].index).filter((_, index) => !header || index > header.last || index < header.first), { today, platform: page, known });

  // A line holding nothing but a date heads the trades below it, but only in lists that begin with such a line.
  const isHeading = lines.map((line) => {
    const rest = withoutDates(line);
    return rest !== line && !line.match(TIME) && !/\d/.test(rest) && rest.replace(/[^\p{L}]/gu, '').length <= 9;
  });
  const headed = isHeading.indexOf(true) >= 0 && isHeading.indexOf(true) < anchors[0].index;

  const attempt = (shift) => {
    const starts = anchors.map((anchor, i) => Math.max(anchor.index - shift, i ? anchors[i - 1].index + 1 : 0));
    let heading = null;
    let line = 0;
    const parts = [];
    anchors.forEach((anchor, i) => {
      for (; line <= anchor.index; line++) if (headed && isHeading[line]) heading = lines[line];
      const end = starts[i + 1] ?? raw.length;
      const own = raw.slice(starts[i], end).filter((_, offset) => !(headed && isHeading[starts[i] + offset]));
      parts.push({ symbol: anchor.symbol, raw: own, heading });
    });
    const read = (part) => ({ ...part, read: readLines(part.heading ? [part.heading, ...part.raw] : part.raw, { today, platform: page, columns: header?.columns, known }) });
    const useful = ({ read: { quantity, money, price } }) => Boolean((quantity && (money || price)) || quantity || money);
    const merged = [];
    for (const part of parts.map(read)) {
      const last = merged[merged.length - 1];
      // The name of an investment is often printed twice for one trade.
      if (last?.symbol === part.symbol && !(last.read.quantity && part.read.quantity)) merged[merged.length - 1] = read({ ...last, raw: [...last.raw, ...part.raw] });
      else merged.push(part);
    }
    return merged.filter(useful);
  };
  const total = (parts) => parts.reduce((sum, { read }) => sum + found(read) + (read.type ? 1 : 0) - (read.unsure ? 2 : 0), 0);
  const [plain, shifted] = [attempt(0), attempt(1)];
  const parts = total(shifted) > total(plain) ? shifted : plain;
  if (parts.length < 2) return [];

  return parts.map(({ symbol, read }) => {
    const complete = {
      ...read,
      type: read.type || shared.type,
      date: read.date || shared.date,
      dateUnsure: read.date ? read.dateUnsure : shared.dateUnsure,
      time: read.time || (read.date ? null : shared.time),
      feePercent: read.feePercent ?? (read.fee === null && !read.feeUnit ? shared.feePercent : null),
      several: false,
      symbols: [{ symbol, score: 9 }],
    };
    const choice = chooseInstrument(complete, matches, { platform: page, held });
    return { symbol, read: withFee(complete, symbol), instrument: choice.instrument || null, candidates: matches.filter((item) => item.symbol === symbol) };
  });
}

// A fee charged in the coin itself is worth that many coins at the trade price.
export function withFee(read, symbol) {
  if (!read.feeUnit || read.feeUnit !== symbol || !read.price) return read;
  return { ...read, fee: Number((read.feeAmount * read.price).toFixed(8)), feeUnit: null, feeConverted: symbol };
}

// Japanese funds print the price of 10,000 units, so what was calculated from it has to be scaled.
export function inUnits(read, instrument) {
  const units = instrument?.priceUnits || 1;
  if (units === 1 || !read?.price) return read;
  const scaled = { ...read };
  if (read.calculated === 'money' && read.quantity) scaled.money = Math.round((read.quantity * read.price) / units);
  if (read.calculated === 'quantity' && read.money) scaled.quantity = Math.round((read.money / read.price) * units);
  scaled.unsure = Boolean(scaled.quantity && scaled.money && !close((scaled.quantity * read.price) / units, scaled.money, 0.02));
  return scaled;
}

// --- Words and readings ----------------------------------------------------------------------------------------------

function linesOf(words, slope) {
  const placed = words.map((word) => ({ ...word, middle: (word.y0 + word.y1) / 2 - (slope * (word.x0 + word.x1)) / 2, height: word.y1 - word.y0 })).sort((a, b) => a.middle - b.middle);
  const lines = [];
  for (const word of placed) {
    const line = lines[lines.length - 1];
    if (line && word.middle - line.middle < Math.max(line.height, word.height) * 0.5) {
      line.words.push(word);
      line.middle += (word.middle - line.middle) / line.words.length;
      line.height = Math.max(line.height, word.height);
    } else lines.push({ words: [word], middle: word.middle, height: word.height });
  }
  return lines;
}

// Adds the words of a second reading where the first one saw nothing.
export function fillGaps(words, others) {
  const covers = (a, b) => {
    const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return width > 0 && height > 0 && width * height > 0.2 * Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
  };
  return [...words, ...others.filter((other) => !words.some((word) => covers(word, other)))];
}

// The tilt at which the words fall on the fewest, straightest lines, up to about four degrees either way.
export function tiltOf(words) {
  const heights = words.map((word) => word.y1 - word.y0).sort((a, b) => a - b);
  const height = heights[Math.floor(heights.length / 2)] || 1;
  let best = { slope: 0, cost: Infinity };
  for (let step = 0; step <= 70; step++) {
    for (const slope of step ? [step / 1000, -step / 1000] : [0]) {
      const lines = linesOf(words, slope);
      const spread = lines.reduce((sum, line) => sum + line.words.reduce((total, word) => total + Math.abs(word.middle - line.middle), 0), 0);
      const cost = lines.length + spread / height / 2;
      if (cost < best.cost - 1e-9) best = { slope, cost };
    }
  }
  return best.slope;
}

/**
 * Rebuilds the lines of a photo from the position of every word ({ text, x0, y0, x1, y1 }), so that what stood below each
 * other in the photo stands below each other in the text. `slope` is how much a line rises or falls per pixel.
 */
export function layout(words, slope = tiltOf(words)) {
  if (!words.length) return '';
  const lines = linesOf(words, slope);
  const unit = words.reduce((sum, word) => sum + word.x1 - word.x0, 0) / words.reduce((sum, word) => sum + word.text.length, 0);
  return lines
    .map((line) => {
      let text = '';
      let end = null;
      for (const word of line.words.sort((a, b) => a.x0 - b.x0)) {
        const gap = end === null ? Infinity : word.x0 - end;
        const column = Math.round(word.x0 / unit);
        text += gap < line.height * 0.75 ? ' ' : ' '.repeat(Math.max(column - text.length, text ? 2 : 0));
        text += word.text;
        end = word.x1;
      }
      return text;
    })
    .join('\n');
}

const digitsOf = (value) => String(value).replace('.', '').replace(/^0+|0+$/g, '');
const LABEL_OF = { quantity: 'quantity', price: 'price', money: 'money', fee: 'fee', feePercent: 'fee', date: 'date', time: 'time' };

/**
 * Compares two readings of the same trade. Numbers that multiply up are proven right; otherwise the reading that kept a
 * decimal point is used. Whatever stays different is listed in `doubts`, for the user to check.
 */
export function combine(first, second) {
  if (!second) return { ...first, doubts: first.doubts || [] };
  const result = { ...first, doubts: [] };
  const choices = (key) => [...new Set([first[key], second[key]].filter((value) => value !== null && value !== undefined))];
  const printed = (key) => [...new Set([first, second].filter((item) => item.calculated !== key && item[key] !== null).map((item) => item[key]))];
  const pick = (key) => {
    const values = choices(key);
    if (values.length < 2) return values[0] ?? null;
    result.doubts.push({ field: LABEL_OF[key], values });
    if (typeof values[0] === 'number' && digitsOf(values[0]) === digitsOf(values[1])) return values.find((value) => String(value).includes('.')) ?? values[0];
    return values[0];
  };

  const proven = [];
  for (const quantity of printed('quantity')) for (const price of printed('price')) for (const money of printed('money')) if (close(quantity * price, money, 0.005)) proven.push({ quantity, price, money });
  if (proven.length === 1) Object.assign(result, proven[0], { calculated: null, unsure: false });
  else {
    const amounts = { quantity: printed('quantity'), price: printed('price'), money: printed('money') };
    for (const key of ['quantity', 'price', 'money']) result[key] = amounts[key].length ? pickPrinted(key, amounts[key]) : null;
    result.calculated = null;
    if (result.quantity && result.price && !result.money) Object.assign(result, { money: Number((result.quantity * result.price).toFixed(2)), calculated: 'money' });
    if (!result.quantity && result.price && result.money) Object.assign(result, { quantity: Number((result.money / result.price).toFixed(8)), calculated: 'quantity' });
    result.unsure = Boolean(result.quantity && result.price && result.money && !close(result.quantity * result.price, result.money, 0.02));
  }
  function pickPrinted(key, values) {
    if (values.length < 2) return values[0];
    result.doubts.push({ field: LABEL_OF[key], values });
    if (digitsOf(values[0]) === digitsOf(values[1])) return values.find((value) => String(value).includes('.')) ?? values[0];
    return values[0];
  }

  for (const key of ['date', 'time', 'fee', 'feePercent']) result[key] = pick(key);
  if (result.fee !== null) Object.assign(result, { feePercent: null, feeUnit: null, feeConverted: first.feeConverted || second.feeConverted });
  for (const key of ['type', 'currency', 'platform', 'zone', 'feeUnit', 'feeAmount']) if (key !== 'feeUnit' || result.fee === null) result[key] = first[key] ?? second[key] ?? null;
  result.dateUnsure = first.date ? first.dateUnsure : second.dateUnsure;
  const symbols = new Map([...second.symbols, ...first.symbols].map((item) => [item.symbol, item]));
  result.symbols = [...symbols.values()].sort((a, b) => b.score - a.score);
  result.words = [...new Set([...first.words, ...second.words])].slice(0, 30);
  return result;
}

// Pairs up the trades of two readings of one photo.
export function combineTrades(first, second) {
  const [main, other] = second.length > first.length ? [second, first] : [first, second];
  if (!other.length) return main.map((trade) => ({ ...trade, read: { ...combine(trade.read), once: true } }));
  const left = [...other];
  return main.map((trade) => {
    const index = left.findIndex((item) => item.symbol === trade.symbol);
    const [match] = index < 0 ? [] : left.splice(index, 1);
    return { ...trade, instrument: trade.instrument || match?.instrument || null, read: match ? combine(trade.read, match.read) : { ...combine(trade.read), once: true } };
  });
}
