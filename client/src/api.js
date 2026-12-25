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

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'investoracker', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check your connection and try again.');
  }
  const build = response.headers.get('X-App-Build');
  if (build && build !== __BUILD_ID__ && __BUILD_ID__ !== 'dev') emit({ type: 'update', build });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new ApiError(response.status, data?.error?.code || 'ERROR', data?.error?.message || 'Something went wrong. Try again.');
    if (ACCESS_CODES.includes(error.code) && !path.startsWith('/auth/')) emit({ type: 'access', code: error.code });
    throw error;
  }
  return data;
}

export const post = (path, body = {}) => api(path, { method: 'POST', body });
export const put = (path, body) => api(path, { method: 'PUT', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const remove = (path) => api(path, { method: 'DELETE' });
