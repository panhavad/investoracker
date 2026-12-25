import path from 'node:path';
import { loadConfig, ROOT } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const dev = process.argv.includes('--dev');
if (dev) process.env.PORT ||= '5188';

const config = loadConfig(process.env, { dev });
const db = openDatabase(path.join(config.dataDir, 'investoracker.db'));
const { app, market, portfolio, serveClient, handleErrors } = createApp({ db, config });

let vite;
if (dev) {
  const { createServer } = await import('vite');
  vite = await createServer({ configFile: path.join(ROOT, 'vite.config.js'), server: { middlewareMode: true, hmr: { port: config.port + 1 } }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  serveClient();
}
handleErrors();

market.seedCatalog();
const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Investoracker ${config.version} listening on port ${config.port}${dev ? ` - http://localhost:${config.port}` : ''}`);
});

// Government CSX feed changes a few times a day, so it is read every third cycle at most.
let cycle = 0;
let timer;
async function tick() {
  try {
    await portfolio.refreshAll({ csx: cycle % 3 === 0 });
    await market.refreshCatalog();
  } catch (error) {
    console.error('Price refresh failed:', error);
  }
  cycle += 1;
  timer = setTimeout(tick, config.refreshMinutes * 60_000);
}
tick();

function shutdown() {
  clearTimeout(timer);
  vite?.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
