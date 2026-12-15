import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { defaults, validate, useWeather, useSystem } from './settings.mjs';

export const minute = 60_000;
export const hash = value => createHash('sha256').update(value).digest('hex');

export function directory() {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  if (!isAbsolute(home)) throw Error('CODEX_HOME 必须是绝对路径');
  return join(home, 'environment-context');
}

export function openStore(dir = directory()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'local.sqlite'));
  try {
    db.exec(`PRAGMA busy_timeout = 150;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sensors (
        name TEXT PRIMARY KEY, sample TEXT, sampled INTEGER, due INTEGER NOT NULL,
        job TEXT, failed INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sent INTEGER NOT NULL, digest TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS turns (sid TEXT, tid TEXT, seen INTEGER NOT NULL, PRIMARY KEY(sid,tid));
      CREATE INDEX IF NOT EXISTS seen_turns ON turns(seen);
      CREATE INDEX IF NOT EXISTS sent_sessions ON sessions(sent);
    `);
    return db;
  } catch (err) { db.close(); throw err; }
}

// No subprocess or network call runs inside a write transaction.
export function atomic(db, run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = run();
    db.exec('COMMIT');
    return value;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function readSettings(db) {
  const row = db.prepare('SELECT value FROM settings WHERE id=1').get();
  return row ? validate(JSON.parse(row.value)) : defaults;
}
export function changeSettings(db, patch) {
  return atomic(db, () => {
    const old = readSettings(db);
    const next = validate({ ...old, ...patch });
    if (JSON.stringify(old) === JSON.stringify(next)) return next;
    db.prepare('INSERT OR REPLACE INTO settings VALUES (1, ?)').run(JSON.stringify(next));
    // Invalidate leases as well as cached samples when collection or disclosure changes.
    const changed = (...keys) => keys.some(k => old[k] !== next[k]);
    if (changed('city', 'weather', 'provider', 'weatherMinutes', 'language',
      'condition', 'temperature', 'feelsLike', 'humidity', 'wind') || !useWeather(next))
      db.exec("DELETE FROM sensors WHERE name='weather'");
    if (changed('device','deviceName','battery','charging') || !useSystem(next))
      db.exec("DELETE FROM sensors WHERE name='system'");
    if (next.mode === 'off') db.exec('DELETE FROM sensors; DELETE FROM sessions;');
    else if (next.mode === 'manual') db.exec("DELETE FROM sensors WHERE job IS NOT NULL");
    return next;
  });
}

export function readSamples(db, s, now) {
  const out = {};
  for (const row of db.prepare('SELECT * FROM sensors WHERE sample IS NOT NULL').all()) {
    const age = now - row.sampled;
    const maxAge = row.name === 'system' ? 3 * minute : (s.weatherMinutes + 10) * minute;
    if (age < 0 || age >= maxAge) continue;
    out[row.name] = { value: JSON.parse(row.sample),
      sampled: row.sampled, stale: row.name === 'weather' && (row.failed !== 0 || age >= s.weatherMinutes * minute) };
  }
  return out;
}

// Claim both jobs atomically. A detached worker gets only this random lease, never the user input.
export function claim(db, s, now, force = false) {
  if (s.mode === 'off' || (!force && s.mode === 'manual')) return null;
  const token = randomUUID();
  let count = 0;
  for (const name of ['system', 'weather']) {
    if (!(name === 'system' ? useSystem(s) : useWeather(s))) continue;
    const row = db.prepare('SELECT * FROM sensors WHERE name=?').get(name);
    const maxWait = name === 'weather' ? s.weatherMinutes * minute : minute;
    if (!force && row && row.due > now && row.due - now <= maxWait && (row.job || !(row.sampled > now))) continue;
    db.prepare(`INSERT INTO sensors (name,due,job) VALUES (?,?,?)
      ON CONFLICT(name) DO UPDATE SET due=excluded.due, job=excluded.job`).run(name, now + 35_000, token);
    count++;
  }
  return count ? token : null;
}
export function pending(db, name, token) {
  return !!db.prepare('SELECT 1 FROM sensors WHERE name=? AND job=?').get(name, token);
}
export function complete(db, name, token, value, now) {
  return atomic(db, () => {
    if (!pending(db, name, token)) return false;
    const s = readSettings(db);
    if (!value && name === 'weather') {
      db.prepare('UPDATE sensors SET job=NULL, failed=1, due=? WHERE name=?').run(now + minute, name);
    } else {
      const delay = (name === 'weather' ? s.weatherMinutes : 1) * minute;
      db.prepare('UPDATE sensors SET job=NULL, failed=?, sample=?, sampled=?, due=? WHERE name=?')
        .run(value ? 0 : 1, value ? JSON.stringify(value) : null, now, now + delay, name);
    }
    return true;
  });
}
