const cache = new Map();
function formatter(key, options) {
  if (!cache.has(key)) cache.set(key, new Intl.NumberFormat('en-US', options));
  return cache.get(key);
}

const WHOLE = ['KHR', 'JPY'];
// The narrow symbol would show Hong Kong, Singapore and US dollars all as "$".
const symbolStyle = (currency) => (currency === 'KHR' ? 'narrowSymbol' : 'symbol');

export function money(value, currency = 'USD', { sign = false, compact = false } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  const amount = Math.abs(value) < 0.005 ? 0 : value;
  const digits = WHOLE.includes(currency) ? 0 : 2;
  return formatter(`${currency}|${sign}|${compact}|${digits}`, {
    style: 'currency', currency, currencyDisplay: symbolStyle(currency),
    minimumFractionDigits: compact ? 0 : digits,
    maximumFractionDigits: compact ? 1 : digits,
    ...(compact ? { notation: 'compact' } : {}),
    ...(sign ? { signDisplay: 'exceptZero' } : {}),
  }).format(amount);
}

export function price(value, currency) {
  if (value === null || value === undefined) return '-';
  // Some Tokyo prices have a fraction of a yen.
  if (WHOLE.includes(currency) && value % 1) return formatter(`fraction|${currency}`, { style: 'currency', currency, currencyDisplay: symbolStyle(currency), minimumFractionDigits: 0, maximumFractionDigits: value < 1000 ? 1 : 0 }).format(value);
  if (value > 0 && value < 1) {
    return formatter(`price|${currency}`, { style: 'currency', currency, currencyDisplay: symbolStyle(currency), maximumSignificantDigits: 4 }).format(value);
  }
  return money(value, currency);
}

// Japanese funds are quoted per 10,000 units, while the server counts per unit.
export const unitPrice = (value, row, currency = row.currency) => price(value === null || value === undefined ? value : Number((value * (row.priceUnits || 1)).toFixed(6)), currency);
export const perUnits = (row) => (row.priceUnits > 1 ? `per ${quantity(row.priceUnits)} units` : '');

export const quantity = (value) => formatter('quantity', { maximumFractionDigits: 8 }).format(value ?? 0);
export const percent = (value) =>
  Number.isFinite(value) ? formatter('percent', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(value) : '-';
export const share = (value) => formatter('share', { style: 'percent', maximumFractionDigits: 1 }).format(value || 0);

const toDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value));
export const day = (value) => (value ? toDate(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
export const shortDay = (value) => toDate(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const monthYear = (value) => toDate(value).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
export const clock = (value) => toDate(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const dayTime = (value) => (value ? `${day(value)}, ${clock(value)}` : '-');

export const exactTime = (value) => `${day(value)}, ${localTime(toDate(value))}`;

// Accepts 14:30:05, 14:30, 143005, 1430, 9:05 and 2:30 pm; returns 24-hour HH:MM:SS, or null when it is not a time.
export function readTime(text) {
  const match = String(text).trim().match(/^(\d{1,2})\s*[:.\s]?\s*(\d{2})(?:\s*[:.\s]?\s*(\d{2}))?\s*([ap])?\.?m?\.?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  if (match[4]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (match[4].toLowerCase() === 'p' ? 12 : 0);
  }
  if (hour > 23 || Number(match[2]) > 59 || Number(match[3] || 0) > 59) return null;
  return `${String(hour).padStart(2, '0')}:${match[2]}:${match[3] || '00'}`;
}

export function ago(value) {
  if (!value) return 'never';
  const minutes = Math.round((Date.now() - new Date(value)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return day(value);
}

export const localDate = (when = new Date()) =>
  `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
export const localTime = (when = new Date()) => `${[when.getHours(), when.getMinutes(), when.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':')}`;

export const tone = (value) => (value > 0.005 ? 'up' : value < -0.005 ? 'down' : '');
export const returnOf = (row) => (row.investedUsd > 0 ? row.pnlUsd / row.investedUsd : NaN);
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
