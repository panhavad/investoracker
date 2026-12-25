import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIST = path.join(ROOT, 'dist');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function readBuildId() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST, 'build.json'), 'utf8')).buildId;
  } catch {
    return 'unbuilt';
  }
}

function readSecret(env, dataDir) {
  if (env.APP_SECRET) {
    if (env.APP_SECRET.length < 32) throw new Error('APP_SECRET must be at least 32 characters long');
    return env.APP_SECRET;
  }
  const file = path.join(dataDir, 'secret.key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, crypto.randomBytes(48).toString('base64url'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

export function loadConfig(env = process.env, { dev = false } = {}) {
  const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
  return {
    dev,
    version: pkg.version,
    releaseDate: pkg.releaseDate || null,
    buildId: dev ? 'dev' : readBuildId(),
    port: Number(env.PORT) || 80,
    dataDir,
    secret: readSecret(env, dataDir),
    setupCode: (env.SETUP_CODE || '').trim(),
    publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
    trustProxy: Number(env.TRUST_PROXY) || 0,
    timezone: env.TZ || 'Asia/Phnom_Penh',
    refreshMinutes: Math.max(1, Number(env.PRICE_REFRESH_MINUTES) || 5),
    pagePause: 1500,
    rateLimits: true,
  };
}
