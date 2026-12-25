import zlib from 'node:zlib';

// The Japan Exchange Group publishes every listed company, fund and trust in one Excel file, renewed monthly.
export const LISTING_URL = 'https://www.jpx.co.jp/english/markets/statistics-equities/misc/tvdivq0000001vg2-att/data_e.xlsx';

const LIMIT = 40 * 1024 * 1024;

function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The list is not an Excel file');
  const files = new Map();
  let entry = buffer.readUInt32LE(end + 16);
  for (let count = buffer.readUInt16LE(end + 10); count > 0; count--) {
    const nameLength = buffer.readUInt16LE(entry + 28);
    const name = buffer.toString('utf8', entry + 46, entry + 46 + nameLength);
    const local = buffer.readUInt32LE(entry + 42);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + buffer.readUInt32LE(entry + 20));
    const packed = buffer.readUInt16LE(entry + 10) !== 0;
    files.set(name, () => (packed ? zlib.inflateRawSync(data, { maxOutputLength: LIMIT }) : data).toString('utf8'));
    entry += 46 + nameLength + buffer.readUInt16LE(entry + 30) + buffer.readUInt16LE(entry + 32);
  }
  return files;
}

const decode = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function readSheet(buffer) {
  const files = unzip(buffer);
  const read = (name) => {
    if (!files.has(name)) throw new Error('The Excel file has an unexpected layout');
    return files.get(name)();
  };
  // Japanese cells also carry their phonetic reading (rPh), which is not part of the text.
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((item) => decode([...item[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((part) => part[1]).join('')));
  return [...read('xl/worksheets/sheet1.xml').matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells = {};
    for (const [, column, attributes, content = ''] of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const value = content.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
      cells[column] = /t="s"/.test(attributes) ? shared[Number(value)] ?? '' : decode(value);
    }
    return cells;
  });
}

// Names in capitals become normal words; short ones such as KDDI or NTT and mixed spelling stay as they are.
const readable = (name) =>
  /[a-z]/.test(name)
    ? name
    : name.replace(/[A-Z][A-Z'&]+/g, (word) => (word.length < 5 && !['CO', 'LTD', 'INC', 'CORP', 'BANK', 'FUND', 'LIFE'].includes(word) ? word : word[0] + word.slice(1).toLowerCase()));

export function listings(buffer) {
  const [header, ...rows] = readSheet(buffer);
  const column = (title) => Object.keys(header).find((key) => header[key].startsWith(title));
  const [code, name, section] = [column('Local Code'), column('Name'), column('Section')];
  if (!code || !name || !section) throw new Error('The JPX listing has an unexpected layout');
  return rows
    .filter((row) => /^\d[0-9A-Z]{3}\d?$/.test(row[code] || '') && row[name] && !/PRO Market|Contribution/i.test(row[section]))
    .map((row) => ({
      symbol: `${row[code]}.T`,
      name: readable(row[name]),
      type: /ETF/.test(row[section]) ? 'ETF' : /REIT/.test(row[section]) ? 'REIT' : 'Stock',
    }));
}
