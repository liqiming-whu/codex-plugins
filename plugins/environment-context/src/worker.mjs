import { openStore } from './store.mjs';
import { collectJobs } from './collect.mjs';
const token = process.argv[2];
if (/^[a-f0-9-]{36}$/.test(token)) {
  const db = openStore();
  try { await collectJobs(db, token); } finally { db.close(); }
}
