// Keep stdout a single JSON object even on an unsupported runtime, bad input or a busy store.
import { stdin, stdout } from 'node:process';
const limit = 1024 * 1024;
async function readEvent() {
  const chunks = [];
  let size = 0;
  for await (const chunk of stdin) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}
let db, output = {};
const timer = setTimeout(() => stdin.destroy(), 1200);
try {
  const event = await readEvent();
  clearTimeout(timer);
  const { accepts, submitWithWarmup } = await import('../src/submit.mjs');
  if (accepts(event)) {
    const { openStore } = await import('../src/store.mjs');
    db = openStore();
    output = await submitWithWarmup(db, event);
  }
} catch { /* optional context must not interfere with the prompt */ }
finally {
  clearTimeout(timer);
  try { db?.close(); } catch {}
}
stdout.on('error', () => {});
stdout.write(JSON.stringify(output) + '\n');
