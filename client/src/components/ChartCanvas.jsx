import { useId } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { clock, day, dayTime, monthYear, shortDay, tone } from '../format.js';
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

export function Canvas({ rows, mode, range, markers, usd }) {
  const gradient = useId().replace(/[^a-zA-Z0-9]/g, '');
  const first = rows[0];
  const last = rows[rows.length - 1];
  const byDate = new Map(rows.map((row) => [row.t, row]));

  // The fill switches from green to red exactly where the line crosses zero.
  const high = Math.max(0, ...rows.map((row) => row.pnl));
  const low = Math.min(0, ...rows.map((row) => row.pnl));
  const zero = high === low ? 1 : high / (high - low);
  const span = rows.length > 1 && range !== '1D' ? (new Date(last.t) - new Date(first.t)) / 86_400_000 : 0;
  const tick = (value) => (range === '1D' ? clock(value) : span > 200 ? monthYear(value) : shortDay(value));
  const axis = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted)', fontSize: 12 } };

  return (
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
        <Tooltip content={<Tip range={range} usd={usd} />} cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3' }} />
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
  );
}
