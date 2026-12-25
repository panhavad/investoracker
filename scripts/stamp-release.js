// Runs with `npm version` and records the day the version was raised; the interface shows it next to the version.
import fs from 'node:fs';

const file = new URL('../package.json', import.meta.url);
const { name, version, releaseDate: _, ...rest } = JSON.parse(fs.readFileSync(file, 'utf8'));
const now = new Date();
const releaseDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
fs.writeFileSync(file, `${JSON.stringify({ name, version, releaseDate, ...rest }, null, 2)}\n`);
