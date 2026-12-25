import { useRef, useState } from 'react';
import { Link, Navigate, useOutletContext, useParams } from 'react-router-dom';
import {
  ArrowDownToLine, ArrowUpRight, Award, Banknote, CalendarDays, CalendarPlus, ChevronRight, CircleDollarSign, ExternalLink, FileUp, HandCoins, History, LineChart, Plus,
  RefreshCw, Table2, Tag, Trash2, TrendingDown, TrendingUp, Wallet,
} from 'lucide-react';
import { api, post, remove } from '../api.js';
import { parsePrices } from '../prices.js';
import { useAmount, useApp, useLoad } from '../state.jsx';
import { ago, day, localDate, money, percent, perUnits, plural, quantity, returnOf, share, shortDay, tone, unitPrice } from '../format.js';
import { Donut, PnlChart } from '../components/Chart.jsx';
import { Loader, Loading } from '../components/Loader.jsx';
import { HoldingsTable, TradeIcon, TradesTable } from '../components/Tables.jsx';
import { Button, Empty, Field, FormError, LoadError, Modal, PLATFORM, platformName, Segments, Tile, useAction } from '../components/ui.jsx';

function Stat({ icon, tint, value, label, note, className = '' }) {
  return (
    <div className="card stat">
      <Tile icon={icon} tint={tint} />
      <div><span>{label}</span><small>{note}</small></div>
      <b className={className}>{value}</b>
    </div>
  );
}

function Stats({ totals, rows }) {
  const usd = useAmount();
  const active = rows.filter((row) => row.quantity > 0);
  const best = [...rows].filter((row) => row.investedUsd > 0).sort((a, b) => returnOf(b) - returnOf(a))[0];
  return (
    <div className="stats">
      <Stat icon={Wallet} tint="blue" value={usd(totals.valueUsd)} label="Value now" note={plural(active.length, 'holding')} />
      <Stat icon={Banknote} tint="purple" value={usd(totals.investedUsd)} label="Money put in" note="All purchases" />
      <Stat icon={HandCoins} tint="amber" value={usd(totals.withdrawnUsd)} label="Money withdrawn" note="All withdrawals" />
      <Stat icon={totals.pnlUsd < 0 ? TrendingDown : TrendingUp} tint={totals.pnlUsd < 0 ? 'red' : 'green'} value={usd(totals.pnlUsd, { sign: true })} className={tone(totals.pnlUsd)} label="Profit and loss" note={percent(returnOf(totals))} />
      <Stat icon={CalendarDays} tint="sky" value={usd(totals.dayChangeUsd, { sign: true })} className={tone(totals.dayChangeUsd)} label="Change today" note={day(localDate())} />
      <Stat icon={Award} tint="green" value={best ? best.symbol : '-'} label="Best return" note={best ? percent(returnOf(best)) : 'No holdings yet'} />
    </div>
  );
}

const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
};

function useRefresh() {
  const { changed, toast } = useApp();
  const action = useAction();
  const start = () => action.run(async (report) => {
    try {
      await post('/portfolio/refresh', {}, report);
      changed();
      toast('Prices are up to date');
    } catch (error) {
      toast(error.message, 'error');
    }
  });
  return { ...action, start };
}

function Returns({ rows }) {
  const list = [...rows].filter((row) => row.investedUsd > 0).sort((a, b) => returnOf(b) - returnOf(a)).slice(0, 7);
  const largest = Math.max(0.0001, ...list.map((row) => Math.abs(returnOf(row))));
  return (
    <section className="card">
      <header className="card-head"><div><h2>Return by holding</h2><p>Profit against the money put in</p></div></header>
      {list.length ? (
        <ul className="bars">
          {list.map((row) => (
            <li key={row.instrumentId}>
              <Link to={`/app/holding/${row.instrumentId}`}>{row.symbol}</Link>
              <span className="bar"><i className={returnOf(row) < 0 ? 'bad' : ''} style={{ width: `${Math.max(3, (Math.abs(returnOf(row)) / largest) * 100)}%` }} /></span>
              <b className={tone(row.pnlUsd)}>{percent(returnOf(row))}</b>
            </li>
          ))}
        </ul>
      ) : <p className="quiet">Returns appear after your first purchase.</p>}
    </section>
  );
}

export function Overview() {
  const { user, dataVersion } = useApp();
  const usd = useAmount();
  const { portfolio, holdings, openTrade, jobs } = useOutletContext();
  const refresh = useRefresh();
  const recent = useLoad('Loading your transactions', (report) => api('/transactions', { report }), [dataVersion]);
  if (portfolio.error && !portfolio.data) return <LoadError error={portfolio.error} retry={portfolio.reload} />;
  if (!portfolio.data) return <Loading of={[portfolio]} skeleton="page" />;
  const { totals, platforms, updatedAt, refreshMinutes } = portfolio.data;
  const slices = platforms.filter((item) => item.valueUsd > 0).map((item) => ({ name: PLATFORM[item.id].short, value: item.valueUsd, color: PLATFORM[item.id].color }));

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{greeting()}, {user.name.split(' ')[0]}</h2>
          <p>{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{updatedAt && `. Prices collected ${ago(updatedAt)}, then every ${refreshMinutes} min.`}</p>
        </div>
      </div>
      <Stats totals={totals} rows={holdings} />
      <div className="columns">
        <div className="stack">
          <PnlChart calculating={jobs[0]} />
          <Returns rows={holdings} />
        </div>
        <div className="stack">
          <section className="card">
            <header className="card-head"><h2>Quick actions</h2></header>
            <div className="quick-grid">
              <button className="quick blue" data-tour="buy" onClick={() => openTrade('BUY')}><Plus size={19} />Add purchase</button>
              <button className="quick amber" data-tour="withdraw" onClick={() => openTrade('WITHDRAW')}><ArrowDownToLine size={19} />Withdraw money</button>
              <button className="quick sky" disabled={refresh.busy} onClick={refresh.start}><RefreshCw size={19} className={refresh.busy ? 'spin' : ''} />Refresh prices</button>
              <Link className="quick purple" to="/app/transactions"><History size={19} />All transactions</Link>
            </div>
            {refresh.busy && <Loader percent={refresh.progress.percent} label={refresh.progress.label || 'Collecting prices'} />}
          </section>
          <section className="card">
            <header className="card-head"><div><h2>Where your money is</h2><p>Share of value by platform</p></div></header>
            <div className="allocation">
              <Donut slices={slices} center={usd(totals.valueUsd, { compact: true })} caption="value now" />
              <ul>
                {platforms.map((item) => (
                  <li key={item.id}><i className="dot" style={{ background: PLATFORM[item.id].color }} /><Link to={`/app/platform/${item.id}`}>{PLATFORM[item.id].short}</Link><b>{share(totals.valueUsd ? item.valueUsd / totals.valueUsd : 0)}</b></li>
                ))}
              </ul>
            </div>
          </section>
          <section className="card">
            <header className="card-head"><h2>Recent activity</h2><Link className="more" to="/app/transactions">View all<ChevronRight size={15} /></Link></header>
            {recent.data?.length ? (
              <ul className="activity">
                {recent.data.slice(0, 5).map((row) => (
                  <li key={row.id}><TradeIcon type={row.type} /><div><b>{row.type === 'BUY' ? 'Bought' : 'Withdrew'} {row.symbol}</b><small>{row.paidCurrency ? money(row.paidMoney, row.paidCurrency) : money(row.money, row.currency)}, {platformName(row)}</small></div><time>{day(row.date)}</time></li>
                ))}
              </ul>
            ) : recent.data || recent.error ? <p className="quiet">{recent.error ? recent.error.message : 'Purchases and withdrawals show up here.'}</p> : <Loading of={[recent]} />}
          </section>
        </div>
      </div>
    </>
  );
}

export function Platform() {
  const { id } = useParams();
  const { portfolio, holdings, openTrade } = useOutletContext();
  const info = useLoad('Loading platform details', (report) => api('/platforms', { report }), []);
  if (!PLATFORM[id]) return <Navigate to="/app" replace />;
  const rows = holdings.filter((row) => row.platform === id);
  const totals = portfolio.data?.platforms.find((item) => item.id === id);
  const meta = info.data?.find((item) => item.id === id);
  if (!totals) return portfolio.error ? <LoadError error={portfolio.error} retry={portfolio.reload} /> : <Loading of={[portfolio]} skeleton="page" />;
  return (
    <>
      <div className="page-head">
        <div><h2>{PLATFORM[id].name}</h2>{meta && <p>{meta.instruments.toLocaleString('en-US')} investments to choose from. Prices from {meta.source}.</p>}</div>
        <div className="actions">
          <Button icon={ArrowDownToLine} onClick={() => openTrade('WITHDRAW', { platform: id })}>Withdraw money</Button>
          <Button kind="primary" icon={Plus} onClick={() => openTrade('BUY', { platform: id })}>Add purchase</Button>
        </div>
      </div>
      {rows.length ? (
        <>
          <Stats totals={totals} rows={rows} />
          <PnlChart key={id} scope={`platform:${id}`} />
          <section className="card flush"><header className="card-head"><h2>Holdings</h2></header><HoldingsTable rows={rows} showPlatform={false} /></section>
        </>
      ) : (
        <section className="card"><Empty icon={PLATFORM[id].icon} title={`Nothing from ${PLATFORM[id].name} yet`} text="Add what you bought there, with the date and the money you put in. The chart is drawn from that day."><Button kind="primary" icon={Plus} onClick={() => openTrade('BUY', { platform: id })}>Add purchase</Button></Empty></section>
      )}
    </>
  );
}

export function Holdings() {
  const { portfolio, holdings, openTrade } = useOutletContext();
  const [view, setView] = useState('open');
  const refresh = useRefresh();
  const rows = holdings.filter((row) => view === 'all' || row.quantity > 0);
  return (
    <>
      <div className="page-head">
        <div><h2>Holdings</h2><p>Everything you own across the four platforms</p></div>
        <div className="actions"><Button icon={RefreshCw} busy={refresh.busy} progress={refresh.progress} onClick={refresh.start}>Refresh prices</Button><Button kind="primary" icon={Plus} onClick={() => openTrade('BUY')}>Add purchase</Button></div>
      </div>
      {refresh.busy && <Loader percent={refresh.progress.percent} label={refresh.progress.label || 'Collecting prices'} />}
      <Segments label="Filter" options={[{ value: 'open', label: 'Held now', icon: Wallet }, { value: 'all', label: 'Include fully withdrawn', icon: History }]} value={view} onChange={setView} />
      {portfolio.error && !portfolio.data ? <LoadError error={portfolio.error} retry={portfolio.reload} /> : (
        <section className="card flush">
          {!portfolio.data ? <Loading of={[portfolio]} skeleton="rows" /> : rows.length ? <HoldingsTable rows={rows} /> : <Empty icon={Wallet} title="No holdings yet" text="Add your first purchase to start tracking it."><Button kind="primary" icon={Plus} onClick={() => openTrade('BUY')}>Add purchase</Button></Empty>}
        </section>
      )}
    </>
  );
}

export function Transactions() {
  const { dataVersion } = useApp();
  const { openTrade } = useOutletContext();
  const [platform, setPlatform] = useState('all');
  const transactions = useLoad('Loading your transactions', (report) => api('/transactions', { report }), [dataVersion]);
  const { data, error, reload } = transactions;
  const rows = (data || []).filter((row) => platform === 'all' || row.platform === platform);
  return (
    <>
      <div className="page-head">
        <div><h2>Transactions</h2><p>{data ? `${plural(data.length, 'transaction')} recorded` : 'Purchases and withdrawals'}</p></div>
        <div className="actions"><Button icon={ArrowDownToLine} onClick={() => openTrade('WITHDRAW')}>Withdraw money</Button><Button kind="primary" icon={Plus} onClick={() => openTrade('BUY')}>Add purchase</Button></div>
      </div>
      <Segments label="Platform" options={[{ value: 'all', label: 'All', icon: Table2 }, ...Object.entries(PLATFORM).map(([value, item]) => ({ value, label: item.short, icon: item.icon }))]} value={platform} onChange={setPlatform} />
      {error && !data ? <LoadError error={error} retry={reload} /> : (
        <section className="card flush">{!data ? <Loading of={[transactions]} skeleton="rows" /> : rows.length ? <TradesTable rows={rows} /> : <Empty icon={History} title="No transactions here" text="Purchases and withdrawals you record are listed in this table." />}</section>
      )}
    </>
  );
}

const MAX_PRICES = 5000;
const FUND_LIBRARY = 'https://toushin-lib.fwg.ne.jp/FdsWeb/FDST999900';

// Japanese exports are often written in Shift JIS instead of UTF-8.
async function readText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

function PriceModal({ instrument, onClose }) {
  const { toast, changed } = useApp();
  const { busy, error, progress, run } = useAction();
  const file = useRef(null);
  const units = instrument.priceUnits || 1;
  const [mode, setMode] = useState(units > 1 ? 'many' : 'one');
  const [date, setDate] = useState('');
  const [close, setClose] = useState('');
  const [content, setContent] = useState('');
  const submit = (event) => {
    event.preventDefault();
    run(async (report) => {
      const read = mode === 'one' ? [{ date, close: Number(close.replace(/,/g, '')) }] : parsePrices(content);
      const prices = read.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-MAX_PRICES).map((row) => ({ ...row, close: row.close / units }));
      const { saved } = await post(`/instruments/${instrument.id}/prices`, { prices }, report);
      toast(`${plural(saved, 'price')} saved, chart recalculated`);
      changed();
      onClose();
    });
  };
  return (
    <Modal title={`${instrument.ownPrices ? 'Add prices' : 'Add past prices'} for ${instrument.symbol}`} subtitle={instrument.ownPrices ? 'They only affect your own charts. Import a newer file at any time.' : 'They fill the days before automatic collection started, and only affect your own charts'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <Segments label="How to add" options={[{ value: 'one', label: 'One day', icon: CalendarPlus }, { value: 'many', label: 'Import CSV', icon: FileUp }]} value={mode} onChange={setMode} />
          {mode === 'one' ? (
            <div className="two">
              <Field label="Date" icon={CalendarDays} type="date" min="1990-01-01" max={localDate()} value={date} onChange={(event) => setDate(event.target.value)} required />
              <Field label={units > 1 ? `Price ${perUnits(instrument)}` : 'Closing price'} icon={Tag} inputMode="decimal" value={close} onChange={(event) => setClose(event.target.value)} placeholder={`0 ${instrument.currency}`} required />
            </div>
          ) : (
            <>
              <Field as="textarea" label="Dates and closing prices" icon={Table2} rows={8} value={content} onChange={(event) => setContent(event.target.value)} placeholder={'date,close\n2025-01-15,9800\n2025-01-16,9820'} hint={units > 1 ? `Prices ${perUnits(instrument)}. The price file of the fund library or the fund company can be used as it is.` : 'One day per line. Day-first dates such as 15/01/2025 also work.'} required />
              <input ref={file} type="file" accept=".csv,.txt" hidden onChange={async (event) => { const picked = event.target.files[0]; if (picked) setContent(await readText(picked)); event.target.value = ''; }} />
              <Button icon={FileUp} onClick={() => file.current.click()}>Choose a file</Button>
            </>
          )}
          <FormError error={error} />
        </div>
        <footer><Button type="submit" kind="primary" icon={Plus} busy={busy} progress={progress}>Save prices</Button></footer>
      </form>
    </Modal>
  );
}

export function Holding() {
  const id = Number(useParams().id);
  const { dataVersion, changed, toast } = useApp();
  const usd = useAmount();
  const { holdings, portfolio, openTrade, jobs } = useOutletContext();
  const job = jobs.find((item) => item.instrumentId === id);
  const [adding, setAdding] = useState(false);
  const info = useLoad('Loading the investment', (report) => api(`/instruments/${id}`, { report }), [id, dataVersion]);
  const trades = useLoad('Loading its transactions', (report) => api(`/transactions?instrumentId=${id}`, { report }), [id, dataVersion]);
  const own = useLoad('Loading prices you added', (report) => api(`/instruments/${id}/prices`, { report }), [id, dataVersion]);
  if (info.error && !info.data) return <LoadError error={info.error} retry={info.reload} />;
  if (!info.data || !portfolio.data) return <Loading of={[portfolio, info, trades, own]} skeleton="page" />;
  const instrument = info.data;
  const row = holdings.find((item) => item.instrumentId === id);
  const gap = row && instrument.platform === 'csx' && (!instrument.dailySince || row.firstDate < instrument.dailySince);
  const lastOwn = own.data?.[0]?.date;
  const monthly = gap && instrument.firstMarketDate && instrument.firstMarketDate < instrument.dailySince;

  async function drop(date) {
    try {
      await remove(`/instruments/${id}/prices/${date}`);
      changed();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <>
      <div className="page-head">
        <div className="asset big">
          <Tile icon={PLATFORM[instrument.platform].icon} tint={PLATFORM[instrument.platform].tint} size={22} />
          <div><h2>{instrument.symbol}</h2><p>{instrument.name}{instrument.hint && ` (${instrument.hint})`}, <Link to={`/app/platform/${instrument.platform}`}>{instrument.currency === 'JPY' ? 'Moomoo Japan' : PLATFORM[instrument.platform].name}</Link></p></div>
        </div>
        <div className="actions">
          {row?.quantity > 0 && <Button icon={ArrowDownToLine} onClick={() => openTrade('WITHDRAW', { instrument })}>Withdraw money</Button>}
          <Button kind="primary" icon={Plus} onClick={() => openTrade('BUY', { instrument })}>Add purchase</Button>
        </div>
      </div>
      {!row && (job || trades.data?.length > 0) ? (
        <section className="card">
          <Empty icon={LineChart} title={`Calculating ${instrument.symbol} profit and loss`} text="Your entry is saved. The chart appears here as soon as the prices since that day are collected.">
            {job && <Loader percent={job.percent} label={job.label} />}
          </Empty>
        </section>
      ) : !row ? (
        <section className="card"><Empty icon={LineChart} title={`No ${instrument.symbol} purchases`} text="Record a purchase to draw its chart." /></section>
      ) : (
        <>
          <div className="stats">
            <Stat icon={Wallet} tint="blue" value={usd(row.valueUsd)} label="Value now" note={`${quantity(row.quantity)} held`} />
            <Stat icon={Tag} tint="sky" value={unitPrice(row.price, row)} label="Price now" note={row.priceUnits > 1 ? `P${perUnits(row).slice(1)}, ${row.priceSource === 'trade' ? 'paid' : shortDay(row.priceAsOf)}` : row.priceSource === 'trade' ? 'Your own price' : `As of ${day(row.priceAsOf)}`} />
            <Stat icon={ArrowUpRight} tint="purple" value={row.quantity > 0 ? unitPrice(row.averageCost, row) : '-'} label="Average cost" note="Fees included" />
            <Stat icon={Banknote} tint="purple" value={usd(row.investedUsd)} label="Money put in" note={`Since ${day(row.firstDate)}`} />
            <Stat icon={HandCoins} tint="amber" value={usd(row.withdrawnUsd)} label="Money withdrawn" note="After fees" />
            <Stat icon={row.pnlUsd < 0 ? TrendingDown : CircleDollarSign} tint={row.pnlUsd < 0 ? 'red' : 'green'} value={usd(row.pnlUsd, { sign: true })} className={tone(row.pnlUsd)} label="Profit and loss" note={percent(returnOf(row))} />
          </div>
          {gap && (
            <div className="notice">
              <History size={18} />
              <p>{monthly ? `Until ${day(instrument.dailySince)} only month-end prices are published for ${instrument.symbol}, from ${day(instrument.firstMarketDate)}. The chart moves in monthly steps there${row.firstDate < instrument.firstMarketDate ? ' and uses the price you paid before that' : ''}.` : `No past prices are published for ${instrument.symbol}, so it is collected ${instrument.dailySince ? `from ${day(instrument.dailySince)}` : 'from the next update'}. Before that the chart uses the price you paid.`} Add past prices to fill in more days.</p>
              <Button icon={CalendarPlus} onClick={() => setAdding(true)}>Add past prices</Button>
            </div>
          )}
          {instrument.ownPrices && (
            <div className="notice">
              <FileUp size={18} />
              <p>The company of this fund does not offer its prices to other programs. {lastOwn ? `Your prices reach ${day(lastOwn)}.` : 'Until you add prices, it is valued at what you paid.'} To update it, open the official fund library, find the fund by its name{!/^MF/.test(instrument.symbol) && <> (its code is <b>{instrument.symbol}</b>)</>}, download its price file (CSV) and import it here.</p>
              <a className="button" href={FUND_LIBRARY} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Fund library</a>
              <Button kind="primary" icon={FileUp} onClick={() => setAdding(true)}>Import prices</Button>
            </div>
          )}
          <PnlChart key={id} scope={`instrument:${id}`} trades={trades.data || undefined} calculating={job} />
          <section className="card flush"><header className="card-head"><h2>Transactions</h2></header>{trades.data ? <TradesTable rows={trades.data} showAsset={false} /> : trades.error ? <LoadError error={trades.error} retry={trades.reload} /> : <Loading of={[trades]} skeleton="rows" />}</section>
          {(own.data?.length > 0 || (instrument.platform === 'csx' && !gap)) && (
            <section className="card">
              <header className="card-head"><div><h2>Prices you added</h2><p>Used only on days without a collected price</p></div><Button icon={CalendarPlus} onClick={() => setAdding(true)}>Add past prices</Button></header>
              <ul className="chips">
                {own.data?.slice(0, 60).map((item) => (
                  <li key={item.date}>{day(item.date)}<b>{unitPrice(item.close, instrument)}</b><button className="icon-button small" aria-label={`Remove price of ${day(item.date)}`} onClick={() => drop(item.date)}><Trash2 size={14} /></button></li>
                ))}
              </ul>
              {own.data?.length > 60 && <p className="quiet">and {own.data.length - 60} older prices</p>}
            </section>
          )}
        </>
      )}
      {adding && <PriceModal instrument={instrument} onClose={() => setAdding(false)} />}
    </>
  );
}
