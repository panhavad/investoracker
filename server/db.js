import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Append-only: never edit a released migration, add a new one so existing databases upgrade in place.
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT,
    google_sub TEXT UNIQUE,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active')),
    expires_at TEXT,
    totp_secret TEXT,
    totp_pending TEXT,
    totp_last_step INTEGER NOT NULL DEFAULT 0,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    tour_done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );
  CREATE TABLE recovery_codes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    PRIMARY KEY (user_id, code_hash)
  ) WITHOUT ROWID;
  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK (stage IN ('2fa','full')),
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE licenses (
    id INTEGER PRIMARY KEY,
    key_hash TEXT NOT NULL UNIQUE,
    key_enc TEXT NOT NULL,
    amount INTEGER NOT NULL,
    unit TEXT NOT NULL CHECK (unit IN ('day','week','month','year')),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    redeemed_by TEXT,
    redeemed_at TEXT,
    revoked_at TEXT
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;

  CREATE TABLE instruments (
    id INTEGER PRIMARY KEY,
    platform TEXT NOT NULL CHECK (platform IN ('csx','binance','moomoo','fidelity')),
    symbol TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'Stock',
    exchange TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL,
    provider TEXT NOT NULL,
    provider_symbol TEXT NOT NULL,
    rank INTEGER NOT NULL DEFAULT 1000000,
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE (platform, symbol)
  );
  CREATE INDEX instruments_rank ON instruments(platform, rank, symbol);
  CREATE TABLE prices (
    series TEXT NOT NULL, date TEXT NOT NULL, close REAL NOT NULL,
    PRIMARY KEY (series, date)
  ) WITHOUT ROWID;
  CREATE TABLE splits (
    series TEXT NOT NULL, date TEXT NOT NULL, ratio REAL NOT NULL,
    PRIMARY KEY (series, date)
  ) WITHOUT ROWID;
  CREATE TABLE quotes (
    series TEXT PRIMARY KEY, price REAL NOT NULL, as_of TEXT NOT NULL, updated_at TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE series_meta (
    series TEXT PRIMARY KEY, from_date TEXT, synced_at TEXT, error TEXT
  ) WITHOUT ROWID;
  CREATE TABLE user_prices (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    instrument_id INTEGER NOT NULL REFERENCES instruments(id),
    date TEXT NOT NULL, close REAL NOT NULL,
    PRIMARY KEY (user_id, instrument_id, date)
  ) WITHOUT ROWID;
  CREATE TABLE fx_rates (
    currency TEXT NOT NULL, date TEXT NOT NULL, per_usd REAL NOT NULL,
    PRIMARY KEY (currency, date)
  ) WITHOUT ROWID;

  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    instrument_id INTEGER NOT NULL REFERENCES instruments(id),
    type TEXT NOT NULL CHECK (type IN ('BUY','WITHDRAW')),
    traded_at TEXT NOT NULL,
    trade_date TEXT NOT NULL,
    trade_time TEXT NOT NULL,
    quantity REAL NOT NULL CHECK (quantity > 0),
    money REAL NOT NULL CHECK (money > 0),
    fee REAL NOT NULL DEFAULT 0 CHECK (fee >= 0),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX transactions_user ON transactions(user_id, instrument_id, traded_at);
  CREATE TABLE pnl_points (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    instrument_id INTEGER NOT NULL REFERENCES instruments(id),
    date TEXT NOT NULL,
    quantity REAL NOT NULL, price REAL NOT NULL, price_source TEXT NOT NULL,
    value REAL NOT NULL, cost REAL NOT NULL, invested REAL NOT NULL, withdrawn REAL NOT NULL, pnl REAL NOT NULL,
    value_usd REAL NOT NULL, cost_usd REAL NOT NULL, invested_usd REAL NOT NULL, withdrawn_usd REAL NOT NULL, pnl_usd REAL NOT NULL,
    PRIMARY KEY (user_id, instrument_id, date)
  ) WITHOUT ROWID;
  CREATE INDEX pnl_points_date ON pnl_points(user_id, date);
  CREATE TABLE pnl_intraday (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ts TEXT NOT NULL,
    instrument_id INTEGER NOT NULL REFERENCES instruments(id),
    value_usd REAL NOT NULL, invested_usd REAL NOT NULL, withdrawn_usd REAL NOT NULL, pnl_usd REAL NOT NULL,
    PRIMARY KEY (user_id, ts, instrument_id)
  ) WITHOUT ROWID;
  `,
  'ALTER TABLE transactions ADD COLUMN fee_percent REAL',
  // What was really paid when that was another currency than the investment's own, such as US shares bought with yen.
  `ALTER TABLE transactions ADD COLUMN paid_currency TEXT;
   ALTER TABLE transactions ADD COLUMN paid_money REAL;
   ALTER TABLE transactions ADD COLUMN paid_fee REAL;`,
  // Japanese funds are quoted per 10,000 units; `hint` describes a Japanese name in English words.
  `ALTER TABLE instruments ADD COLUMN price_units INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE instruments ADD COLUMN hint TEXT NOT NULL DEFAULT '';`,
];

export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

  const cache = new Map();
  const prepare = (sql) => {
    let statement = cache.get(sql);
    if (!statement) cache.set(sql, (statement = raw.prepare(sql)));
    return statement;
  };

  const db = {
    raw,
    get: (sql, ...params) => prepare(sql).get(...params),
    all: (sql, ...params) => prepare(sql).all(...params),
    run: (sql, ...params) => prepare(sql).run(...params),
    // Callbacks must be synchronous: awaiting inside would let other requests join the transaction.
    tx(fn) {
      if (raw.isTransaction) return fn();
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => raw.close(),
  };

  const current = raw.prepare('PRAGMA user_version').get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(`Database schema v${current} is newer than this application (v${MIGRATIONS.length}). Deploy the newer version.`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.tx(() => {
      raw.exec(MIGRATIONS[v]);
      raw.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return db;
}

export function settingsStore(db) {
  return {
    get: (key, fallback = null) => db.get('SELECT value FROM settings WHERE key = ?', key)?.value ?? fallback,
    set: (key, value) =>
      db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value)),
    remove: (key) => db.run('DELETE FROM settings WHERE key = ?', key),
  };
}
