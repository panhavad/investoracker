export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const listeners = new Set();
export const onApiEvent = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const emit = (event) => listeners.forEach((listener) => listener(event));

const ACCESS_CODES = ['SIGNED_OUT', 'ACCOUNT_PENDING', 'ACCOUNT_EXPIRED', 'PASSWORD_CHANGE_REQUIRED'];

// Reads the answer while reporting how much has arrived. Slow routes answer with a stream of their own progress instead.
async function readBody(response, report) {
  const streamed = response.headers.get('Content-Type')?.includes('text/event-stream');
  if (!report || !response.body) return { status: response.status, data: await response.json().catch(() => null) };
  const size = Number(response.headers.get('Content-Length')) || 0;
  const decoder = new TextDecoder();
  let content = '';
  let received = 0;
  let last = null;
  if (!streamed) report(0.5);
  for await (const chunk of chunksOf(response.body)) {
    received += chunk.length;
    content += decoder.decode(chunk, { stream: true });
    if (!streamed) {
      if (size) report(0.5 + Math.min(0.5, received / size / 2));
      continue;
    }
    const events = content.split('\n\n');
    content = events.pop();
    for (const event of events) {
      last = JSON.parse(event.slice('data: '.length));
      if (last.progress) report(last.progress.percent / 100, last.progress.label);
    }
  }
  if (streamed) {
    if (!last || last.progress) throw new ApiError(0, 'OFFLINE', 'The connection was interrupted. Check the result before trying again.');
    return { status: last.status, data: last.body };
  }
  try {
    return { status: response.status, data: JSON.parse(content) };
  } catch {
    return { status: response.status, data: null };
  }
}

async function* chunksOf(body) {
  const reader = body.getReader();
  for (;;) {
    let next;
    try {
      next = await reader.read();
    } catch {
      throw new ApiError(0, 'OFFLINE', 'The connection was interrupted. Check the result before trying again.');
    }
    if (next.done) return;
    yield next.value;
  }
}

// `report(fraction, label)` is optional and is called while the request makes progress.
export async function api(path, { method = 'GET', body, report } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'investoracker',
        Accept: report ? 'text/event-stream, application/json' : 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check your connection and try again.');
  }
  const build = response.headers.get('X-App-Build');
  if (build && build !== __BUILD_ID__ && __BUILD_ID__ !== 'dev') emit({ type: 'update', build });
  const { status, data } = await readBody(response, report);
  if (status < 200 || status > 299) {
    const error = new ApiError(status, data?.error?.code || 'ERROR', data?.error?.message || 'Something went wrong. Try again.');
    if (ACCESS_CODES.includes(error.code) && !path.startsWith('/auth/')) emit({ type: 'access', code: error.code });
    throw error;
  }
  return data;
}

export const post = (path, body = {}, report) => api(path, { method: 'POST', body, report });
export const put = (path, body, report) => api(path, { method: 'PUT', body, report });
export const patch = (path, body, report) => api(path, { method: 'PATCH', body, report });
export const remove = (path, report) => api(path, { method: 'DELETE', report });

// The currency the user chose to see the portfolio in, kept on this device.
export const VIEW_CURRENCIES = ['USD', 'KHR', 'JPY'];
export function chosenCurrency() {
  try {
    const saved = localStorage.getItem('currency');
    return VIEW_CURRENCIES.includes(saved) ? saved : 'USD';
  } catch {
    return 'USD';
  }
}
