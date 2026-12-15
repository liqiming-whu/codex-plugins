import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { useWeather, useSystem } from './settings.mjs';
import { atomic, claim, hash, minute, readSamples, readSettings } from './store.mjs';
import { shouldSend, snapshot } from './snapshot.mjs';

export function startWorker(token) {
  if (!token) return;
  const worker = spawn(process.execPath, [fileURLToPath(new URL('./worker.mjs', import.meta.url)), token],
    { windowsHide: true, detached: true, stdio: 'ignore' });
  worker.on('error', () => {}); // A failed launch expires with its lease.
  worker.unref();
}
export function accepts(event) {
  const goodId = id => typeof id === 'string' && id.length <= 256 && !!id.trim();
  return event?.hook_event_name === 'UserPromptSubmit' && goodId(event.session_id) && goodId(event.turn_id);
}

// Wait only for missing samples. Warm and stale-but-labelled readings never
// delay the user. Another session may be refreshing the same local sensors.
export async function submitWithWarmup(db, event, schedule = startWorker) {
  if (!accepts(event)) return {};
  const sid = hash(event.session_id), tid = hash(event.turn_id);
  const warmup = atomic(db, () => {
    const s = readSettings(db);
    if (s.mode === 'manual' || s.mode === 'off') return { skip: true };
    if (db.prepare('SELECT 1 FROM turns WHERE sid=? AND tid=?').get(sid, tid)) return { skip: true };
    if (!s.coldWaitMs || s.mode === 'once' && db.prepare('SELECT 1 FROM sessions WHERE sid=?').get(sid)) return {};
    const now = Date.now(), cache = readSamples(db, s, now);
    const missing = [];
    if (useSystem(s) && !cache.system) missing.push('system');
    if (useWeather(s) && !cache.weather) missing.push('weather');
    if (!missing.length) return {};
    const token = claim(db, s, now);
    return { token, missing, budget: s.coldWaitMs };
  });
  if (warmup.skip) return {};
  if (warmup.missing) {
    const deadline = performance.now() + warmup.budget;
    if (warmup.token) {
      try { schedule(warmup.token); } catch { return submit(db, event, Date.now(), schedule); }
    }
    const running = db.prepare('SELECT 1 FROM sensors WHERE name=? AND job IS NOT NULL');
    while (performance.now() < deadline && warmup.missing.some(key => running.get(key))) {
      await delay(Math.min(45, Math.max(1, deadline - performance.now())));
    }
  }
  return submit(db, event, Date.now(), schedule);
}

// Turn receipts and the previous sent digest commit together, even with concurrent CLIs.
export function submit(db, event, now = Date.now(), schedule = startWorker) {
  if (!accepts(event)) return {};
  const sid = hash(event.session_id), tid = hash(event.turn_id);
  const result = atomic(db, () => {
    const s = readSettings(db);
    if (s.mode === 'off' || s.mode === 'manual') return {};
    const added = db.prepare('INSERT OR IGNORE INTO turns VALUES (?,?,?)').run(sid, tid, now);
    if (!added.changes) return {};
    const cutoff = now - 30 * 1440 * minute;
    db.prepare('DELETE FROM turns WHERE seen < ?').run(cutoff);
    db.prepare('DELETE FROM sessions WHERE sent < ?').run(cutoff);
    const prev = db.prepare('SELECT * FROM sessions WHERE sid=?').get(sid);
    if (s.mode === 'once' && prev && JSON.parse(prev.digest).settings === hash(JSON.stringify(s))) return {};
    const token = claim(db, s, now);
    const { text, digest } = snapshot(s, readSamples(db, s, now), now);
    if (!text || !shouldSend(s, prev, digest, now)) return { token };
    db.prepare('INSERT OR REPLACE INTO sessions VALUES (?,?,?)').run(sid, now, JSON.stringify(digest));
    return { token, text };
  });
  if (result.token) {
    try { schedule(result.token); } catch { /* still send a valid local snapshot */ }
  }
  return result.text ? {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: result.text },
  } : {};
}
