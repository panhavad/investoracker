import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine, ArrowLeftRight, Clock3, Coins, Hourglass, KeyRound, LayoutDashboard, LogOut, Menu, Plus, Search, Settings, ShieldCheck,
  CircleHelp, UserRound, Users, Wallet, X,
} from 'lucide-react';
import { api, post } from '../api.js';
import { useApp, useJobs, usePortfolio } from '../state.jsx';
import { Loader } from './Loader.jsx';
import { day } from '../format.js';
import { Button, Field, FormError, Logo, PasswordField, PLATFORM, Segments, ThemeButton, useAction } from './ui.jsx';
import { TradeModal } from './TradeModal.jsx';
import { Tour } from './Tour.jsx';

const NAV = [
  { items: [{ to: '/app', end: true, label: 'Overview', icon: LayoutDashboard, tour: 'overview' }] },
  { title: 'Platforms', tour: 'platforms', items: Object.entries(PLATFORM).map(([id, item]) => ({ to: `/app/platform/${id}`, label: item.name, icon: item.icon })) },
  { title: 'Portfolio', items: [{ to: '/app/holdings', label: 'Holdings', icon: Wallet }, { to: '/app/transactions', label: 'Transactions', icon: ArrowLeftRight, tour: 'transactions' }] },
  { title: 'Administration', admin: true, items: [{ to: '/app/admin/users', label: 'Users', icon: Users, badge: 'pending' }, { to: '/app/admin/licenses', label: 'License keys', icon: KeyRound }, { to: '/app/admin/settings', label: 'Settings', icon: Settings }] },
  { title: 'Account', items: [{ to: '/app/account', label: 'Account and security', icon: ShieldCheck, tour: 'account' }] },
];

function useLogout() {
  const { setUser, toast } = useApp();
  const navigate = useNavigate();
  return async () => {
    try {
      await post('/auth/logout');
      setUser(null);
      navigate('/login');
    } catch (error) {
      toast(error.message, 'error');
    }
  };
}

function UserMenu({ locked }) {
  const { user } = useApp();
  const logout = useLogout();
  const who = <><span><b>{user.name}</b><small>{user.role === 'admin' ? 'Administrator' : 'Investor'}</small></span><i className="avatar"><UserRound size={17} /></i></>;
  return (
    <>
      {locked ? <div className="who" title={user.email}>{who}</div> : <Link className="who" to="/app/account" title={user.email}>{who}</Link>}
      <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={18} /></button>
    </>
  );
}

function Sidebar({ open, close, pending, locked, startTour }) {
  const { user, config } = useApp();
  return (
    <aside className={open ? 'sidebar open' : 'sidebar'}>
      <div className="brand">
        <Logo />
        <b>Investoracker</b>
        <button className="icon-button only-narrow" aria-label="Close menu" onClick={close}><X size={18} /></button>
      </div>
      <nav aria-label="Main" inert={locked}>
        {NAV.filter((group) => !group.admin || user.role === 'admin').map((group) => (
          <div key={group.title || 'top'} data-tour={group.tour}>
            {group.title && <h2>{group.title}</h2>}
            {group.items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} onClick={close} data-tour={item.tour}>
                <item.icon size={17} />{item.label}
                {item.badge && pending > 0 && <span className="badge" title={`${pending} waiting for approval`}>{pending}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-foot">
        <div><b>Version {config.version}</b>{config.releaseDate && <small>Released {day(config.releaseDate)}</small>}</div>
        {startTour && <button className="icon-button" data-tour="help" aria-label="Help and tour" title="Help and tour" onClick={startTour}><CircleHelp size={18} /></button>}
      </div>
    </aside>
  );
}

function Palette({ holdings, onClose, openTrade }) {
  const { user } = useApp();
  const navigate = useNavigate();
  const ref = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const entries = useMemo(() => {
    const all = [
      { label: 'Record a purchase', hint: 'Action', icon: Plus, run: () => openTrade('BUY') },
      { label: 'Record a withdrawal', hint: 'Action', icon: ArrowDownToLine, run: () => openTrade('WITHDRAW') },
      ...holdings.map((row) => ({ label: `${row.symbol} ${row.name}`, hint: PLATFORM[row.platform].short, icon: PLATFORM[row.platform].icon, run: () => navigate(`/app/holding/${row.instrumentId}`) })),
      ...NAV.filter((group) => !group.admin || user.role === 'admin').flatMap((group) => group.items.map((item) => ({ label: item.label, hint: 'Page', icon: item.icon, run: () => navigate(item.to) }))),
    ];
    const match = query.trim().toLowerCase();
    return all.filter((entry) => entry.label.toLowerCase().includes(match)).slice(0, 12);
  }, [query, holdings, user.role]);

  const choose = (entry) => {
    onClose();
    entry?.run();
  };
  function onKeyDown(event) {
    if (event.key === 'ArrowDown') setActive((index) => Math.min(index + 1, entries.length - 1));
    else if (event.key === 'ArrowUp') setActive((index) => Math.max(index - 1, 0));
    else if (event.key === 'Enter') choose(entries[active]);
    else return;
    event.preventDefault();
  }

  return (
    <dialog ref={ref} className="palette" aria-label="Search" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => event.target === ref.current && onClose()}>
      <div className="palette-box">
        <label className="palette-input"><Search size={18} /><input value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} placeholder="Search holdings, pages and actions" aria-label="Search" autoFocus /></label>
        <div className="palette-list">
          {entries.map((entry, index) => (
            <button key={`${entry.hint}${entry.label}`} className={index === active ? 'active' : ''} onMouseMove={() => setActive(index)} onClick={() => choose(entry)}>
              <entry.icon size={17} /><span>{entry.label}</span><small>{entry.hint}</small>
            </button>
          ))}
          {!entries.length && <p className="quiet">Nothing matches "{query}"</p>}
        </div>
      </div>
    </dialog>
  );
}

const TITLES = [
  [/^\/app$/, 'Overview'], [/^\/app\/holdings/, 'Holdings'], [/^\/app\/holding\//, 'Holding'], [/^\/app\/transactions/, 'Transactions'], [/^\/app\/account/, 'Account and security'],
  [/^\/app\/admin\/users/, 'Users'], [/^\/app\/admin\/licenses/, 'License keys'], [/^\/app\/admin\/settings/, 'Settings'],
];

function LockedPanel() {
  const { user, setUser, toast, loadSession } = useApp();
  const { busy, error, progress, run } = useAction();
  const [key, setKey] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  if (user.status === 'pending') {
    return (
      <div className="lock-card">
        <span className="tile amber large"><Hourglass size={24} /></span>
        <h1>Waiting for approval</h1>
        <p>Your account was created. An administrator has to approve it before you can use the application.</p>
        <FormError error={error} />
        <Button busy={busy} progress={progress} icon={Clock3} onClick={() => run(loadSession)}>Check again</Button>
      </div>
    );
  }
  if (user.expired) {
    return (
      <form className="lock-card" onSubmit={(event) => { event.preventDefault(); run(async (report) => { const data = await post('/auth/redeem', { key }, report); setUser(data.user); toast(`Account active until ${day(data.user.expiresAt)}`); }); }}>
        <span className="tile red large"><Clock3 size={24} /></span>
        <h1>Your account has expired</h1>
        <p>It ended on {day(user.expiresAt)}. Your data is safe. Enter a license key to continue, or ask your administrator to renew the account.</p>
        <Field label="License key" icon={KeyRound} value={key} onChange={(event) => setKey(event.target.value.toUpperCase())} placeholder="INVT-XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" spellCheck="false" required />
        <FormError error={error} />
        <Button type="submit" kind="primary wide" busy={busy} progress={progress} icon={ShieldCheck}>Reactivate account</Button>
      </form>
    );
  }
  return (
    <form className="lock-card" onSubmit={(event) => { event.preventDefault(); run(async (report) => { const data = await post('/auth/password', { current, next }, report); setUser(data.user); toast('Password changed'); }); }}>
      <span className="tile blue large"><KeyRound size={24} /></span>
      <h1>Choose your own password</h1>
      <p>An administrator set the current one, so it has to be replaced before you continue.</p>
      <PasswordField label="Current password" icon={KeyRound} value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" required />
      <PasswordField label="New password" icon={KeyRound} value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" minLength={10} hint="At least 10 characters" required />
      <FormError error={error} />
      <Button type="submit" kind="primary wide" busy={busy} progress={progress} icon={ShieldCheck}>Save password</Button>
    </form>
  );
}

function LockedShell() {
  return (
    <div className="shell locked">
      <Sidebar locked />
      <div className="main">
        <header className="topbar"><h1>Overview</h1><span className="spacer" /><ThemeButton /><UserMenu locked /></header>
        <main>
          <div className="ghost" inert aria-hidden="true">
            <div className="stats">{Array.from({ length: 6 }, (_, index) => <div className="card stat" key={index}><span className="tile" /><b /><small /></div>)}</div>
            <div className="card tall" />
          </div>
          <div className="lock"><LockedPanel /></div>
        </main>
      </div>
    </div>
  );
}

export function Shell() {
  const { user } = useApp();
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.status !== 'active' || user.expired || user.mustChangePassword) return <LockedShell />;
  return <ActiveShell />;
}

function ActiveShell() {
  const { user, setUser, currency, setCurrency, dataVersion } = useApp();
  const portfolio = usePortfolio();
  const jobs = useJobs();
  const location = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [trade, setTrade] = useState(null);
  const [touring, setTouring] = useState(!user.tourDone);
  const [pending, setPending] = useState(0);
  const holdings = portfolio.data?.holdings || [];
  const currencies = portfolio.data?.currencies || ['USD'];
  const openTrade = (type, extra = {}) => setTrade({ type, ...extra });

  useEffect(() => {
    if (user.role !== 'admin') return undefined;
    const check = () => api('/admin/users').then((users) => setPending(users.filter((item) => item.status === 'pending').length)).catch(() => {});
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [user.role, location.pathname, dataVersion]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!document.querySelector('dialog[open]')) setPalette(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    document.querySelector('.main')?.scrollTo(0, 0);
  }, [location.pathname]);

  const platform = location.pathname.match(/^\/app\/platform\/(\w+)/)?.[1];
  const title = PLATFORM[platform]?.name || TITLES.find(([pattern]) => pattern.test(location.pathname))?.[1] || 'Investoracker';
  useEffect(() => {
    document.title = `${title} - Investoracker`;
  }, [title]);

  return (
    <div className="shell">
      <a className="skip" href="#content">Skip to content</a>
      <Sidebar open={menu} close={() => setMenu(false)} pending={pending} startTour={() => { setMenu(false); navigate('/app'); setTouring(true); }} />
      {menu && <button className="scrim" aria-label="Close menu" onClick={() => setMenu(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="icon-button only-narrow" aria-label="Open menu" onClick={() => setMenu(true)}><Menu size={20} /></button>
          <h1>{title}</h1>
          <span className="spacer" />
          <button className="search" data-tour="search" onClick={() => setPalette(true)}><Search size={16} /><span>Search</span><kbd>Ctrl K</kbd></button>
          <Segments label="Display currency" options={currencies.map((value) => ({ value, label: value }))} value={currency} onChange={setCurrency} />
          <label className="currency-select"><Coins size={16} aria-hidden="true" /><select aria-label="Display currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>{currencies.map((value) => <option key={value}>{value}</option>)}</select></label>
          <ThemeButton />
          <UserMenu />
        </header>
        <main id="content"><Outlet context={{ portfolio, holdings, openTrade, jobs }} /></main>
      </div>
      {jobs.length > 0 && (
        <section className="jobs" aria-label="Calculating in the background">
          <h2>Calculating in the background</h2>
          <p>You can keep using the application.</p>
          {jobs.slice(0, 3).map((job) => <Loader key={job.id} percent={job.percent} label={job.label.includes(job.symbol) ? job.label : `${job.symbol}: ${job.label}`} />)}
          {jobs.length > 3 && <small>and {jobs.length - 3} more waiting</small>}
        </section>
      )}
      {palette && <Palette holdings={holdings} openTrade={openTrade} onClose={() => setPalette(false)} />}
      {trade && <TradeModal {...trade} holdings={holdings} onClose={() => setTrade(null)} />}
      {touring && location.pathname === '/app' && (
        <Tour
          onNarrow={setMenu}
          onDone={() => {
            setTouring(false);
            setMenu(false);
            if (!user.tourDone) post('/auth/tour').then((data) => setUser(data.user)).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
