import '@fontsource-variable/figtree';
import './styles.css';
import './screens.css';
import { track } from '../../shared/progress.js';
import { api, chosenCurrency } from './api.js';
import { loadPart, partsFor } from './parts.js';

// This file stays tiny so the percentage appears at once; everything else is loaded from here, side by side.
const at = (id) => document.getElementById(id);

function show({ percent, label }) {
  if (!at('boot-label')) return;
  at('boot-label').textContent = label;
  at('boot-percent').textContent = `${percent}%`;
  at('boot-bar').style.width = `${percent}%`;
  at('boot-label').parentElement.setAttribute('aria-valuenow', percent);
}

async function boot() {
  const path = location.pathname;
  const session = Promise.withResolvers();
  session.promise.catch(() => {});
  const inside = path.startsWith('/app');
  try {
    const [app, config, me, portfolio] = await track(
      [
        { label: 'Loading the application', weight: 4, run: (report) => loadPart('app', report) },
        { label: 'Loading server settings', run: (report) => api('/config', { report }) },
        {
          label: 'Checking your account',
          run: async (report) => {
            try {
              const data = await api('/auth/me', { report });
              session.resolve(data);
              return data;
            } catch (error) {
              session.reject(error);
              throw error;
            }
          },
        },
        {
          label: 'Loading your portfolio',
          weight: inside ? 2 : 0,
          run: async (report) => {
            const { user } = await session.promise;
            const usable = inside && user?.status === 'active' && !user.expired && !user.mustChangePassword;
            return usable ? api(`/portfolio/summary?currency=${chosenCurrency()}`, { report }) : null;
          },
        },
        ...partsFor(path).map(([name, label]) => ({ label, weight: 2, run: (report) => loadPart(name, report) })),
      ],
      show,
    );
    app.start(at('root'), { config, session: { user: me.user || null, stage: me.stage || null }, portfolio });
  } catch (error) {
    if (!at('boot-label')) throw error;
    const retry = Object.assign(document.createElement('button'), { className: 'button', textContent: 'Try again', onclick: () => location.reload() });
    const message = Object.assign(document.createElement('p'), { textContent: error.code ? error.message : 'The application could not be downloaded. Check your connection and try again.' });
    message.setAttribute('role', 'alert');
    at('boot-label').closest('.loader').replaceWith(message, retry);
  }
}
boot();