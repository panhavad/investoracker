import { useId, useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartSpline, Scale, TrendingUp } from 'lucide-react';
import { api } from '../api.js';
import { useApp, useLoad } from '../state.jsx';
import { clock, day, dayTime, monthYear, shortDay, tone } from '../format.js';
import { Empty, LoadError, Segments } from './ui.jsx';

const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'ALL'].map((value) => ({ value, label: value === 'ALL' ? 'All' : value }));
const MODES = [
  { value: 'pnl', label: 'Profit and loss', icon: TrendingUp },
  { value: 'value', label: 'Value vs money in', icon: Scale },
];

function Tip({ active, payload, range, usd }) {
  const point = active && payload?.[0]?.payload;
  if (!point) return null;
  return (
    <div className="chart-tip">
      <strong>{range === '1D' ? dayTime(point.t) : day(point.t)}</strong>
      <dl>
        <dt>Profit and loss</dt><dd className={tone(point.pnl)}>{usd(point.pnl, { sign: true })}</dd>
        <dt>Value</dt><dd>{usd(point.value)}</dd>
        <dt>Money in</dt><dd>{usd(point.invested)}</dd>
        {point.withdrawn > 0 && <><dt>Withdrawn</dt><dd>{usd(point.withdrawn)}</dd></>}
      </dl>
    </div>
  );
}

export function PnlChart({ scope = 'all', title = 'Profit and loss', trades = [], note }) {
  const { usd, dataVersion } = useApp();
  const [range, setRange] = useState('ALL');
  const [mode, setMode] = useState('pnl');
  const gradient = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { data, error, reload } = useLoad(async () => ({ range, rows: await api(`/portfolio/history?scope=${scope}&range=${range}`) }), [scope, range, dataVersion]);

  const rows = useMemo(() => (data?.rows || []).map((row) => ({ ...row, net: row.invested - row.withdrawn })), [data]);
  const shownRange = data?.range || range;
  const first = rows[0];
  const last = rows[rows.length - 1];
  const change = last ? last.pnl - (shownRange === 'ALL' ? 0 : first.pnl) : 0;

  // The fill switches from green to red exactly where the line crosses zero.
  const high = Math.max(0, ...rows.map((row) => row.pnl));
  const low = Math.min(0, ...rows.map((row) => row.pnl));
  const zero = high === low ? 1 : high / (high - low);
  const span = rows.length > 1 && shownRange !== '1D' ? (new Date(last.t) - new Date(first.t)) / 86_400_000 : 0;
  const tick = (value) => (shownRange === '1D' ? clock(value) : span > 200 ? monthYear(value) : shortDay(value));
  const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted)', fontSize: 12 } };
  const markers = shownRange === '1D' ? [] : trades.filter((trade) => first && trade.date >= first.t);
  const byDate = new Map(rows.map((row) => [row.t, row]));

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
      {error && !data ? (
        <LoadError error={error} retry={reload} />
      ) : data && rows.length < 2 ? (
        <Empty
          icon={ChartSpline}
          title={rows.length ? 'The line starts with the next price' : 'No points yet'}
          text={range === '1D' ? 'Today\'s chart fills in as prices are collected through the day.' : 'Record a purchase and the chart is drawn from that day to today.'}
        />
      ) : (
        <div className="chart" role="img" aria-label={last ? `${title}: ${usd(last.pnl, { sign: true })} on ${day(last.t)}` : title}>
          {rows.length > 1 && (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 10, right: 6, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={`${gradient}fill`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="var(--up)" stopOpacity="0.28" />
                    <stop offset={zero} stopColor="var(--up)" stopOpacity="0.03" />
                    <stop offset={zero} stopColor="var(--down)" stopOpacity="0.03" />
                    <stop offset="1" stopColor="var(--down)" stopOpacity="0.28" />
                  </linearGradient>
                  <linearGradient id={`${gradient}line`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset={zero} stopColor="var(--up)" />
                    <stop offset={zero} stopColor="var(--down)" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="t" tickFormatter={tick} minTickGap={48} {...axis} />
                <YAxis width={66} tickFormatter={(value) => usd(value, { compact: true })} domain={mode === 'pnl' ? ['auto', 'auto'] : [0, 'auto']} {...axis} />
                <Tooltip content={<Tip range={shownRange} usd={usd} />} cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3' }} />
                {mode === 'pnl' ? (
                  <>
                    <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.6} />
                    <Area dataKey="pnl" type="linear" baseValue={0} stroke={high === low ? 'var(--muted)' : `url(#${gradient}line)`} strokeWidth={2.2} fill={`url(#${gradient}fill)`} isAnimationActive={false} />
                  </>
                ) : (
                  <>
                    <Area dataKey="value" type="linear" stroke="var(--accent)" strokeWidth={2.2} fill="var(--accent)" fillOpacity={0.1} isAnimationActive={false} />
                    <Line dataKey="net" type="stepAfter" stroke="var(--purple)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                  </>
                )}
                {markers.map((trade) => byDate.has(trade.date) && (
                  <ReferenceDot key={trade.id} x={trade.date} y={byDate.get(trade.date)[mode === 'pnl' ? 'pnl' : 'value']} r={5}
                    fill={trade.type === 'BUY' ? 'var(--blue)' : 'var(--amber)'} stroke="var(--surface)" strokeWidth={2} />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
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
