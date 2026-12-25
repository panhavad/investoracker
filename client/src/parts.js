import { api } from './api.js';

// Parts of the application that are downloaded only when they are needed.
const PARTS = {
  app: ['Loading the application', () => import('./app.jsx'), 'app'],
  public: ['Loading the sign-in page', () => import('./pages/Public.jsx'), 'Public'],
  shell: ['Loading the menu', () => import('./components/Shell.jsx'), 'Shell'],
  portfolio: ['Loading the portfolio pages', () => import('./pages/Portfolio.jsx'), 'Portfolio'],
  manage: ['Loading the account and settings pages', () => import('./pages/Manage.jsx'), 'Manage'],
  photo: ['Loading the photo reader', () => import('./photo.js'), 'photo.js'],
  canvas: ['Loading the chart', () => import('./components/ChartCanvas.jsx'), 'ChartCanvas'],
};
const loaded = {};

// File sizes written into the page by the build (see vite.config.js); empty on the development server.
const sizes = JSON.parse(document.querySelector('meta[name=parts]')?.content || '{}');
const downloads = new Map();

// Puts a file in the browser cache while counting its bytes. The import that follows then reads it from there.
function download(url, onBytes) {
  if (!downloads.has(url)) {
    const entry = { bytes: 0, watchers: new Set() };
    entry.done = (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const reader = response.body.getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        entry.bytes += next.value.length;
        entry.watchers.forEach((watcher) => watcher());
      }
    })();
    entry.done.catch(() => downloads.delete(url));
    downloads.set(url, entry);
  }
  const entry = downloads.get(url);
  const watcher = () => onBytes(entry.bytes);
  entry.watchers.add(watcher);
  watcher();
  return entry.done.finally(() => entry.watchers.delete(watcher));
}

async function fetchPart(name, report) {
  const files = sizes[PARTS[name][2]] || [];
  const total = files.reduce((sum, [, size]) => sum + size, 0);
  const received = files.map(() => 0);
  await Promise.all(
    files.map(([url], index) =>
      download(url, (bytes) => {
        received[index] = bytes;
        report?.(Math.min(0.99, received.reduce((sum, value) => sum + value, 0) / total));
      }),
    ),
  );
  return PARTS[name][1]();
}
export const partLabel = (name) => PARTS[name][0];
export const loadedPart = (name) => loaded[name] ?? null;

export function partsFor(path) {
  const names = !path.startsWith('/app') ? ['public'] : /^\/app\/(admin|account)/.test(path) ? ['shell', 'manage'] : ['shell', 'portfolio'];
  return names.map((name) => [name, partLabel(name)]);
}

export async function loadPart(name, report) {
  if (loaded[name]) return loaded[name];
  try {
    return (loaded[name] = await fetchPart(name, report));
  } catch {
    // Parts of an older build disappear from the server after an update, so an open tab has to start over once.
    await api('/version');
    let last = Date.now();
    try {
      last = Number(sessionStorage.getItem('part-reload'));
    } catch {
      // Without storage a reload loop could not be detected, so the error is shown instead.
    }
    if (Date.now() - last > 30_000) {
      sessionStorage.setItem('part-reload', Date.now());
      location.reload();
      return new Promise(() => {});
    }
    throw new Error('This part of the application could not be downloaded. Reload the page.');
  }
}

// Fetches the remaining parts while the browser is idle, so moving between pages does not wait.
export function loadPartsWhenIdle() {
  const next = () => {
    const name = Object.keys(PARTS).find((item) => !loaded[item]);
    if (!name || navigator.connection?.saveData) return;
    fetchPart(name).then((module) => {
      loaded[name] = module;
      schedule();
    }, () => {});
  };
  const schedule = () => (window.requestIdleCallback ? requestIdleCallback(next, { timeout: 3000 }) : setTimeout(next, 500));
  schedule();
}