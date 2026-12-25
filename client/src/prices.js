// Accepts "date,price" lines or an exchange export with a header row naming its date and close columns.
export function parsePrices(source) {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const cells = (line) => (line.match(/"[^"]*"|[^,;\t]+/g) || []).map((cell) => cell.replace(/^"|"$/g, '').trim());
  let dateColumn = 0;
  let priceColumn = 1;
  const header = cells(lines[0] || '').map((cell) => cell.toLowerCase());
  if (!/\d/.test(header[0] || '')) {
    dateColumn = Math.max(0, header.findIndex((cell) => cell.includes('date')));
    const found = header.findIndex((cell) => /close|closing/.test(cell));
    priceColumn = found >= 0 ? found : header.findIndex((cell) => cell.includes('price'));
    if (priceColumn < 0) throw new Error('The header row needs a "date" and a "close" or "price" column');
    lines.shift();
  }
  if (!lines.length) throw new Error('No prices found');
  return lines.map((line, index) => {
    const row = cells(line);
    const text = (row[dateColumn] || '').slice(0, 10);
    const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    const local = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
    const close = Number((row[priceColumn] || '').replace(/,/g, ''));
    if (!parts || !(close > 0)) throw new Error(`Line ${index + 1} is not a date and a price: ${line.slice(0, 60)}`);
    return { date: `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`, close };
  });
}
