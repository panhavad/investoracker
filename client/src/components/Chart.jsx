import { useMemo, useState } from 'react';
import { ChartSpline, Scale, TrendingUp } from 'lucide-react';
import { api } from '../api.js';
import { useApp, useLoad } from '../state.jsx';
import { money } from '../format.js';
import { day, tone } from '../format.js';
import { thin } from '../thin.js';
import { Loader, Loading, usePart } from './Loader.jsx';
import { Empty, LoadError, Segments } from './ui.jsx';

const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'ALL'].map((value) => ({ value, label: value === 'ALL' ? 'All' : value }));
const PERIODS = { '1D': 'today', '1W': 'the last week', '1M': 'the last month', '3M': 'the last 3 months', '1Y': 'the last year', ALL: 'every day since your first purchase' };
const NO_TRADES = [];
const MODES = [
  { value: 'pnl', label: 'Profit and loss', icon: TrendingUp },
  { value: 'value', label: 'Value vs money in', icon: Scale },
];

export function PnlChart({ scope = 'all', title = 'Profit and loss', trades = NO_TRADES, note, calculating }) {
  const { currency, dataVersion } = useApp();
  const [range, setRange] = useState('ALL');
  const [mode, setMode] = useState('pnl');
  const part = usePart('canvas');
  const Canvas = part.data?.Canvas;
  const history = useLoad(`Loading profit and loss for ${PERIODS[range]}`, async (report) => ({ range, currency, rows: await api(`/portfolio/history?scope=${scope}&range=${range}&currency=${currency}`, { report }) }), [scope, range, currency, dataVersion]);
  const { data, reload } = history;
  const error = history.error || part.error;
  const switching = data && (data.range !== range || data.currency !== currency) && !history.error;
  const usd = (amount, options) => money(amount, data?.currency, options);

  const rows = useMemo(() => (data?.rows || []).map((row) => ({ ...row, net: row.invested - row.withdrawn })), [data]);
  const drawn = useMemo(() => thin(rows, trades.map((trade) => trade.date)), [rows, trades]);
  const shownRange = data?.range || range;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const change = last ? last.pnl - (shownRange === 'ALL' ? 0 : first.pnl) : 0;

  const markers = shownRange === '1D' ? [] : trades.filter((trade) => first && trade.date >= first.t);

  return (
    <section className="card chart-card" data-tour="chart">
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          <p>
            {last ? <><b className={tone(change)}>{usd(change, { sign: true })}</b> {shownRange === 'ALL' ? `since ${day(first.t)}` : 'over this period'}</> : 'One point is stored for every day you hold something'}
          </p>
        </div>
        <Segments label="Period" options={RANGES} value={range} onChange={setRange} />
      </header>
      <Segments label="Chart type" options={MODES} value={mode} onChange={setMode} />
      {error && !(data && Canvas) ? (
        <LoadError error={error} retry={part.error ? () => location.reload() : reload} />
      ) : !data || !Canvas ? (
        <div className="chart waiting"><Loading of={[part, history]} /></div>
      ) : rows.length < 2 && !switching ? (
        <Empty
          icon={ChartSpline}
          title={calculating ? 'Calculating profit and loss' : rows.length ? 'The line starts with the next price' : 'No points yet'}
          text={calculating ? calculating.label : range === '1D' ? 'Today\'s chart fills in as prices are collected through the day.' : 'Record a purchase and the chart is drawn from that day to today.'}
        />
      ) : (
        <div className={`chart ${switching ? 'switching' : ''}`} role="img" aria-label={last ? `${title}: ${usd(last.pnl, { sign: true })} on ${day(last.t)}` : title}>
          {switching && <Loader {...history.progress} />}
          {rows.length > 1 && (
            <Canvas rows={drawn} mode={mode} range={shownRange} markers={markers} usd={usd} />
          )}
        </div>
      )}
      {(mode === 'value' || markers.length > 0 || note) && rows.length > 1 && (
        <footer className="legend">
          {mode === 'value' && <><span><i className="dot accent" />Current value</span><span><i className="dot purple" />Money in minus withdrawals</span></>}
          {markers.length > 0 && <><span><i className="dot blue" />Purchase</span><span><i className="dot amber" />Withdrawal</span></>}
          {note && <span>{note}</span>}
        </footer>
      )}
    </section>
  );
}

export function Donut({ slices, center, caption }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = 44;
  const length = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg className="donut" viewBox="0 0 112 112" role="img" aria-label={slices.map((slice) => `${slice.name} ${Math.round((slice.value / total) * 100)}%`).join(', ')}>
      <circle cx="56" cy="56" r={radius} fill="none" stroke="var(--line)" strokeWidth="13" />
      {total > 0 && slices.map((slice) => {
        const size = (slice.value / total) * length;
        const start = offset;
        offset += size;
        return <circle key={slice.name} cx="56" cy="56" r={radius} fill="none" stroke={slice.color} strokeWidth="13" strokeDasharray={`${size} ${length - size}`} strokeDashoffset={-start} transform="rotate(-90 56 56)" />;
      })}
      <text x="56" y="56" textAnchor="middle" className="donut-value">{center}</text>
      <text x="56" y="69" textAnchor="middle" className="donut-caption">{caption}</text>
    </svg>
  );
}
