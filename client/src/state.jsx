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

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [session, setSession] = useState({ loading: true, user: null, stage: null });
  const [failed, setFailed] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [update, setUpdate] = useState(null);
  const [theme, setThemeState] = useState(document.documentElement.dataset.theme);
  const [currency, setCurrencyState] = useState(stored('currency', 'USD'));
  const [khrPerUsd, setKhrPerUsd] = useState(null);
  const [dataVersion, setDataVersion] = useState(0);
  const nextToast = useRef(1);

  const toast = useCallback((message, kind = 'success') => {
    const id = nextToast.current++;
    setToasts((list) => [...list, { id, message, kind }]);
    setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), kind === 'error' ? 8000 : 4500);
  }, []);

  const loadConfig = useCallback(async () => setConfig(await api('/config')), []);
  const loadSession = useCallback(async () => {
    const data = await api('/auth/me');
    setSession({ loading: false, user: data.user || null, stage: data.stage || null });
  }, []);
  const setUser = useCallback((user) => setSession({ loading: false, user, stage: null }), []);

  const boot = useCallback(async () => {
    setFailed(false);
    try {
      await Promise.all([loadConfig(), loadSession()]);
    } catch {
      setFailed(true);
    }
  }, [loadConfig, loadSession]);

  useEffect(() => {
    boot();
  }, [boot]);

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
      currency: shown, setCurrency, khrPerUsd, setKhrPerUsd,
      usd: (amount, options) => money(amount === null || amount === undefined ? amount : amount * rate, shown, options),
      dataVersion, changed: () => setDataVersion((n) => n + 1),
    };
  }, [config, loadConfig, session, setUser, loadSession, toast, theme, setTheme, currency, setCurrency, khrPerUsd, dataVersion]);

  if (failed) {
    return (
      <div className="boot">
        <CircleAlert size={28} />
        <p>The server cannot be reached.</p>
        <button className="button" onClick={boot}><RefreshCw size={16} />Try again</button>
      </div>
    );
  }
  if (!config || session.loading) return <div className="boot" aria-busy="true"><RefreshCw size={22} className="spin" /></div>;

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

// Loads data for a view and reloads it when `deps` change. Keeps showing the previous data while refreshing.
export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++run.current;
    setState((previous) => ({ ...previous, loading: true }));
    try {
      const data = await loader();
      if (turn === run.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (turn === run.current) setState((previous) => ({ data: previous.data, error, loading: false }));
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
  const { dataVersion, setKhrPerUsd } = useApp();
  const result = useLoad(async () => {
    const data = await api('/portfolio/summary');
    setKhrPerUsd(data.khrPerUsd);
    return data;
  }, [dataVersion]);
  useEffect(() => {
    const timer = setInterval(result.reload, 60_000);
    return () => clearInterval(timer);
  }, [result.reload]);
  return result;
}
