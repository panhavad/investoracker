import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, RefreshCw, X } from 'lucide-react';
import { api, onApiEvent } from './api.js';
import { money } from './format.js';

const Context = createContext(null);
export const useApp = () => useContext(Context);

const stored = (key, fallback) => {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing can refuse storage; the choice then lasts for this visit only.
  }
};

// `initial` holds what the starter in main.jsx already loaded.
export function AppProvider({ initial, children }) {
  const [config, setConfig] = useState(initial.config);
  const [session, setSession] = useState(initial.session);
  const firstPortfolio = useRef(initial.portfolio);
  const [toasts, setToasts] = useState([]);
  const [update, setUpdate] = useState(null);
  const [theme, setThemeState] = useState(document.documentElement.dataset.theme);
  const [currency, setCurrencyState] = useState(stored('currency', 'USD'));
  const [khrPerUsd, setKhrPerUsd] = useState(initial.portfolio?.khrPerUsd ?? null);
  const [dataVersion, setDataVersion] = useState(0);
  const nextToast = useRef(1);

  const toast = useCallback((message, kind = 'success') => {
    const id = nextToast.current++;
    setToasts((list) => [...list, { id, message, kind }]);
    setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), kind === 'error' ? 8000 : 4500);
  }, []);

  const loadConfig = useCallback(async () => setConfig(await api('/config')), []);
  const loadSession = useCallback(async (report) => {
    const data = await api('/auth/me', { report });
    setSession({ user: data.user || null, stage: data.stage || null });
  }, []);
  const setUser = useCallback((user) => setSession({ user, stage: null }), []);

  useEffect(
    () =>
      onApiEvent((event) => {
        if (event.type === 'access') loadSession().catch(() => {});
        if (event.type === 'update') setUpdate(event.build);
      }),
    [loadSession],
  );

  // Tabs left open notice a deployment within a minute, or as soon as they are looked at again.
  useEffect(() => {
    const check = () => document.visibilityState === 'visible' && api('/version').catch(() => {});
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  useEffect(() => {
    if (!update) return;
    let reloadedFor = update;
    try {
      reloadedFor = sessionStorage.getItem('reloaded-for');
    } catch {
      // Without storage a reload loop could not be detected, so only the banner is shown.
    }
    const typing = document.querySelector('dialog[open]') || document.activeElement?.matches?.('input, textarea, select');
    if (reloadedFor !== update && !typing) {
      sessionStorage.setItem('reloaded-for', update);
      location.reload();
    }
  }, [update]);

  const setTheme = useCallback((value) => {
    document.documentElement.dataset.theme = value;
    store('theme', value);
    setThemeState(value);
  }, []);
  const setCurrency = useCallback((value) => {
    store('currency', value);
    setCurrencyState(value);
  }, []);

  const value = useMemo(() => {
    const shown = currency === 'KHR' && khrPerUsd ? 'KHR' : 'USD';
    const rate = shown === 'KHR' ? khrPerUsd : 1;
    return {
      config, loadConfig, ...session, setUser, loadSession, toast, theme, setTheme,
      currency: shown, setCurrency, khrPerUsd, setKhrPerUsd, firstPortfolio,
      usd: (amount, options) => money(amount === null || amount === undefined ? amount : amount * rate, shown, options),
      dataVersion, changed: () => setDataVersion((n) => n + 1),
    };
  }, [config, loadConfig, session, setUser, loadSession, toast, theme, setTheme, currency, setCurrency, khrPerUsd, dataVersion]);

  return (
    <Context.Provider value={value}>
      {children}
      {update && (
        <div className="update-bar" role="status">
          <RefreshCw size={16} />A new version is ready.
          <button className="button small" onClick={() => location.reload()}>Reload now</button>
        </div>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast ${item.kind}`}>
            {item.kind === 'error' ? <CircleAlert size={18} /> : <CircleCheck size={18} />}
            <span>{item.message}</span>
            <button className="icon-button small" aria-label="Dismiss" onClick={() => setToasts((list) => list.filter((entry) => entry.id !== item.id))}><X size={15} /></button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

/**
 * Loads data for a view and reloads it when `deps` change. Keeps showing the previous data while refreshing.
 * `loader(report)` may report how far it is; `progress` then says what is being loaded and the percentage.
 */
export function useLoad(label, loader, deps, initial = null) {
  const [state, setState] = useState({ data: initial, error: null, loading: true, progress: { percent: 0, label } });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++run.current;
    const report = (fraction, detail) => {
      if (turn === run.current) setState((previous) => ({ ...previous, progress: { percent: Math.floor(fraction * 100), label: detail || label } }));
    };
    setState((previous) => ({ ...previous, loading: true, progress: { percent: 0, label } }));
    try {
      const data = await loader(report);
      if (turn === run.current) setState((previous) => ({ ...previous, data, error: null, loading: false }));
    } catch (error) {
      if (turn === run.current) setState((previous) => ({ ...previous, error, loading: false }));
    }
  }, deps);
  useEffect(() => {
    reload();
    return () => {
      run.current++;
    };
  }, [reload]);
  return { ...state, reload };
}

export function usePortfolio() {
  const { dataVersion, setKhrPerUsd, firstPortfolio } = useApp();
  const result = useLoad('Loading your portfolio', async (report) => {
    const data = await api('/portfolio/summary', { report });
    setKhrPerUsd(data.khrPerUsd);
    return data;
  }, [dataVersion], firstPortfolio.current);
  // Used for the first view only, so it can never appear for someone who signs in later.
  useEffect(() => {
    firstPortfolio.current = null;
  }, []);
  useEffect(() => {
    const timer = setInterval(result.reload, 60_000);
    return () => clearInterval(timer);
  }, [result.reload]);
  return result;
}

// Follows the calculations the server runs in the background and refreshes the figures when one ends.
export function useJobs() {
  const { dataVersion, changed, toast } = useApp();
  const [jobs, setJobs] = useState([]);
  const seen = useRef(null);
  useEffect(() => {
    let alive = true;
    let timer;
    const check = async () => {
      let next = 3000;
      try {
        const list = await api('/portfolio/jobs');
        if (!alive) return;
        setJobs(list.filter((job) => job.state === 'running'));
        const ended = list.filter((job) => job.state !== 'running');
        // Calculations that had ended before this page opened are already part of its figures.
        const fresh = seen.current ? ended.filter((job) => !seen.current.has(job.id)) : [];
        seen.current = new Set(ended.map((job) => job.id));
        if (fresh.length) {
          for (const job of fresh) toast(job.message || `${job.symbol} profit and loss is calculated up to today`, job.state === 'failed' ? 'error' : 'success');
          changed();
          return;
        }
        if (!list.some((job) => job.state === 'running')) return;
        next = 700;
      } catch {
        if (!alive) return;
      }
      timer = setTimeout(check, next);
    };
    check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [dataVersion]);
  return jobs;
}
