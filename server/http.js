export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code = 'INVALID_INPUT') => new HttpError(400, code, message);
export const notFound = (message = 'Not found') => new HttpError(404, 'NOT_FOUND', message);

export function text(value, label, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') {
    if (min === 0 && (value === undefined || value === null)) return '';
    throw badRequest(`${label} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min) throw badRequest(min === 1 ? `${label} is required` : `${label} must be at least ${min} characters`);
  if (trimmed.length > max) throw badRequest(`${label} must be at most ${max} characters`);
  return trimmed;
}

export function email(value) {
  const address = text(value, 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(address)) throw badRequest('Enter a valid email address');
  return address;
}

export function password(value) {
  if (typeof value !== 'string' || value.length < 10) throw badRequest('Password must be at least 10 characters');
  if (value.length > 200) throw badRequest('Password must be at most 200 characters');
  return value;
}

export function oneOf(value, label, options) {
  if (!options.includes(value)) throw badRequest(`${label} must be one of: ${options.join(', ')}`);
  return value;
}

export function integer(value, label, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < min || number > max) throw badRequest(`${label} must be a whole number from ${min} to ${max}`);
  return number;
}

export function positive(value, label, { zero = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value > 1e15 || (zero ? value < 0 : value <= 0)) {
    throw badRequest(`${label} must be ${zero ? 'zero or more' : 'greater than zero'}`);
  }
  return value;
}

export function isoDate(value, label = 'Date') {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw badRequest(`${label} must look like 2026-01-31`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw badRequest(`${label} is not a real date`);
  if (value < '1990-01-01') throw badRequest(`${label} must be 1990 or later`);
  return value;
}

export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const formatters = new Map();
export function dateIn(timezone, when = new Date()) {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timezone, formatter);
  }
  return formatter.format(when);
}

// Month arithmetic clamps to the last day (31 Jan + 1 month = 28/29 Feb) instead of rolling into March.
export function addDuration(from, amount, unit) {
  const date = new Date(from);
  if (unit === 'day' || unit === 'week') {
    date.setUTCDate(date.getUTCDate() + amount * (unit === 'week' ? 7 : 1));
  } else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + amount * (unit === 'year' ? 12 : 1));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, last));
  }
  return date.toISOString();
}

export async function pool(items, size, worker) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      while (queue.length) await worker(queue.shift());
    }),
  );
}

export const longDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function describeError(error, log = console) {
  const known = error instanceof HttpError;
  const status = error.status || error.statusCode || 500;
  if (status >= 500 && !known) log.error(error);
  const message = known ? error.message : status < 500 ? 'The request could not be read' : 'Something went wrong on the server';
  return { status, body: { error: { code: known ? error.code : 'ERROR', message } } };
}

/**
 * For routes that take a while. Clients that accept an event stream receive { progress: { percent, label } } events and
 * finally { status, body }; every other client gets the same plain JSON answer as before.
 * The handler returns { status, body } and calls onProgress on the way.
 */
export function withProgress(handler, log) {
  return async (req, res) => {
    if (!req.get('Accept')?.includes('text/event-stream')) {
      const { status = 200, body } = await handler(req, () => {});
      return res.status(status).json(body);
    }
    const send = (event) => {
      if (!res.headersSent) res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      const { status = 200, body } = await handler(req, (progress) => send({ progress }));
      send({ status, body });
    } catch (error) {
      if (!res.headersSent) throw error;
      send(describeError(error, log));
    }
    return res.end();
  };
}

// Lets pending progress reach the browser before a calculation keeps the server busy.
export const breathe = () => new Promise((resolve) => setImmediate(resolve));
