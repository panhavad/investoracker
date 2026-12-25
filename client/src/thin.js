const LIMIT = 600;

// Drawing thousands of points freezes the browser and a screen cannot show them anyway. Long periods keep the highest and
// lowest point of every stretch, both ends and the given dates, so the line looks the same. Every day stays stored.
export function thin(rows, dates = [], limit = LIMIT) {
  if (rows.length <= limit) return rows;
  const keep = new Set([0, rows.length - 1]);
  const size = rows.length / (limit / 2);
  for (let start = 0; start < rows.length; start += size) {
    const from = Math.floor(start);
    const to = Math.min(rows.length, Math.floor(start + size));
    let low = from;
    let high = from;
    for (let i = from; i < to; i++) {
      if (rows[i].pnl < rows[low].pnl) low = i;
      if (rows[i].pnl > rows[high].pnl) high = i;
    }
    keep.add(low).add(high);
  }
  const wanted = new Set(dates);
  return rows.filter((row, index) => keep.has(index) || wanted.has(row.t));
}