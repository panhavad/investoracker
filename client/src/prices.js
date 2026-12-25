const DATE = /date|年月日|基準日|日付/i;
const CLOSE = /close|closing/i;
const PRICE = /price|基準価額/i;

// Accepts "date,price" lines, an exchange export with a header row naming its date and close columns, or the price file of a
// Japanese fund, which may start with the name of the fund.
export function parsePrices(source) {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const cells = (line) => (line.match(/"[^"]*"|[^,;\t]+/g) || []).map((cell) => cell.replace(/^"|"$/g, '').trim());
  let dateColumn = 0;
  let priceColumn = 1;
  const titled = lines.slice(0, 5).findIndex((line) => DATE.test(line) && (CLOSE.test(line) || PRICE.test(line)));
  if (titled > 0) lines.splice(0, titled);
  const header = cells(lines[0] || '');
  if (titled >= 0 || !/\d/.test(header[0] || '')) {
    dateColumn = Math.max(0, header.findIndex((cell) => DATE.test(cell)));
    const found = header.findIndex((cell) => CLOSE.test(cell));
    priceColumn = found >= 0 ? found : header.findIndex((cell) => PRICE.test(cell));
    if (priceColumn < 0) throw new Error('The header row needs a "date" and a "close" or "price" column');
    lines.shift();
  }
  if (!lines.length) throw new Error('No prices found');
  return lines.map((line, index) => {
    const row = cells(line);
    const text = (row[dateColumn] || '').replace(/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日.*$/, '$1-$2-$3').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3').slice(0, 10);
    const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    const local = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
    const close = Number((row[priceColumn] || '').replace(/,/g, ''));
    if (!parts || !(close > 0)) throw new Error(`Line ${index + 1} is not a date and a price: ${line.slice(0, 60)}`);
    return { date: `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`, close };
  });
}
