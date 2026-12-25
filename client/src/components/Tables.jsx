import { ArrowDownToLine, ArrowUpRight, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { remove } from '../api.js';
import { useAmount, useApp } from '../state.jsx';
import { day, money, percent, perUnits, quantity, returnOf, tone, unitPrice } from '../format.js';
import { Confirm, PLATFORM, platformName, Tile } from './ui.jsx';
import { TradeModal } from './TradeModal.jsx';

export function HoldingsTable({ rows, showPlatform = true }) {
  const usd = useAmount();
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Investment</th><th className="num">Quantity</th><th className="num">Average cost</th><th className="num">Price now</th><th className="num">Value</th><th className="num">Profit and loss</th><th aria-label="Open" /></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.instrumentId} className="clickable" onClick={() => navigate(`/app/holding/${row.instrumentId}`)}>
              <td>
                <div className="asset">
                  <Tile icon={PLATFORM[row.platform].icon} tint={PLATFORM[row.platform].tint} />
                  <div><Link to={`/app/holding/${row.instrumentId}`} onClick={(event) => event.stopPropagation()}>{row.symbol}</Link><small>{showPlatform ? `${platformName(row)}, ${row.name}` : row.name}</small></div>
                </div>
              </td>
              <td className="num" data-label="Quantity">{row.quantity > 0 ? quantity(row.quantity) : <span className="quiet">Withdrawn</span>}</td>
              <td className="num" data-label="Average cost">{row.quantity > 0 ? unitPrice(row.averageCost, row) : '-'}</td>
              <td className="num" data-label="Price now">{unitPrice(row.price, row)}<small>{row.priceSource === 'trade' ? 'your price' : `as of ${day(row.priceAsOf)}`}</small></td>
              <td className="num" data-label="Value">{usd(row.valueUsd)}{row.currency !== 'USD' && <small>{money(row.value, row.currency)}</small>}</td>
              <td className="num" data-label="Profit and loss"><b className={tone(row.pnlUsd)}>{usd(row.pnlUsd, { sign: true })}</b><small className={tone(row.pnlUsd)}>{percent(returnOf(row))}</small></td>
              <td className="go"><ChevronRight size={16} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TradeIcon({ type }) {
  return type === 'BUY' ? <Tile icon={ArrowUpRight} tint="green" /> : <Tile icon={ArrowDownToLine} tint="amber" />;
}

export function TradesTable({ rows, showAsset = true }) {
  const { toast, changed } = useApp();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Transaction</th><th>Date</th><th className="num">Quantity</th><th className="num">Price</th><th className="num">Money</th><th>Note</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td><div className="asset"><TradeIcon type={row.type} /><div>{showAsset ? <Link to={`/app/holding/${row.instrumentId}`}>{row.symbol}</Link> : <b>{row.type === 'BUY' ? 'Purchase' : 'Withdrawal'}</b>}<small>{showAsset ? `${row.type === 'BUY' ? 'Purchase' : 'Withdrawal'}, ${platformName(row)}` : platformName(row)}</small></div></div></td>
                <td data-label="Date">{day(row.date)}<small>{row.time}</small></td>
                <td className="num" data-label="Quantity">{quantity(row.quantity)}</td>
                <td className="num" data-label="Price">{unitPrice(row.price, row)}{row.priceUnits > 1 && <small>{perUnits(row)}</small>}</td>
                <td className="num" data-label="Money"><b>{money(row.money, row.currency)}</b>{row.paidCurrency && <small>paid {money(row.paidMoney, row.paidCurrency)}</small>}{row.fee > 0 && <small>fee {money(row.fee, row.currency)}{row.feePercent !== null && ` (${row.feePercent}%)`}</small>}</td>
                <td className="note-cell" data-label="Note">{row.note || <span className="quiet">-</span>}</td>
                <td className="actions">
                  <button className="icon-button small" aria-label={`Edit ${row.symbol} transaction of ${day(row.date)}`} title="Edit" onClick={() => setEditing(row)}><Pencil size={15} /></button>
                  <button className="icon-button small" aria-label={`Delete ${row.symbol} transaction of ${day(row.date)}`} title="Delete" onClick={() => setDeleting(row)}><Trash2 size={15} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <TradeModal type={editing.type} trade={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Confirm
          title="Delete this transaction?" icon={Trash2} action="Delete"
          message={`${deleting.type === 'BUY' ? 'Purchase' : 'Withdrawal'} of ${quantity(deleting.quantity)} ${deleting.symbol} on ${day(deleting.date)}. Your profit history is recalculated without it.`}
          onClose={() => setDeleting(null)}
          onConfirm={async (report) => { await remove(`/transactions/${deleting.id}`, report); toast('Transaction deleted'); changed(); }}
        />
      )}
    </>
  );
}
