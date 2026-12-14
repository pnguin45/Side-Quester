// Storage. Two interchangeable backends with the same async interface:
//  - a local SQLite file, using Node's built-in node:sqlite (default)
//  - a hosted Turso database over its HTTP API, when TURSO_DATABASE_URL is set.
//    Turso keeps your data on free hosts whose own disks get wiped (like Render's free plan).
// Both speak SQLite, so the schema and queries are identical. No dependencies.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    tz TEXT NOT NULL DEFAULT 'UTC',
    avatar TEXT NOT NULL DEFAULT '🧭',
    filters TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS custom_quests (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS active (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    quest TEXT NOT NULL,
    daily INTEGER NOT NULL DEFAULT 0,
    party_id TEXT,
    created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS completions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    quest_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    rarity TEXT NOT NULL,
    xp INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    stars INTEGER NOT NULL DEFAULT 0,
    photo TEXT,
    daily INTEGER NOT NULL DEFAULT 0,
    ai INTEGER NOT NULL DEFAULT 0,
    party_id TEXT,
    day TEXT NOT NULL,
    ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS completions_user ON completions(user_id, ts)`,
  `CREATE INDEX IF NOT EXISTS completions_party ON completions(party_id)`,
  `CREATE TABLE IF NOT EXISTS photos (
    name TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    mime TEXT NOT NULL,
    data BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reactions (
    completion_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    PRIMARY KEY (completion_id, user_id, emoji))`,
  `CREATE TABLE IF NOT EXISTS friendships (
    a INTEGER NOT NULL,
    b INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (a, b))`,
  `CREATE INDEX IF NOT EXISTS friendships_b ON friendships(b)`,
  `CREATE TABLE IF NOT EXISTS parties (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    owner_id INTEGER NOT NULL,
    quest TEXT NOT NULL,
    created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS party_members (
    party_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (party_id, user_id))`,
];

// ---------- local SQLite file ----------
async function openLocal(file) {
  const { DatabaseSync } = await import('node:sqlite');
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  for (const s of SCHEMA) db.exec(s);
  const cache = new Map();
  const st = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const fix = r => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? Buffer.from(v) : v]));
  return {
    kind: 'sqlite',
    get: async (sql, ...a) => fix(st(sql).get(...a)),
    all: async (sql, ...a) => st(sql).all(...a).map(fix),
    run: async (sql, ...a) => { const r = st(sql).run(...a); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; },
    // Run several writes as one transaction: all of them happen, or none.
    async batch(steps) {
      db.exec('BEGIN');
      try { for (const [sql, ...a] of steps) st(sql).run(...a); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

// ---------- Turso over HTTP ----------
const enc = v => {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'number') return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  return { type: 'text', value: String(v) };
};
const dec = v => {
  switch (v.type) {
    case 'null': return null;
    case 'integer': return Number(v.value);
    case 'float': return Number(v.value);
    case 'blob': return Buffer.from(v.base64 || '', 'base64');
    default: return v.value;
  }
};
const stmt = (sql, args) => ({ sql, args: args.map(enc) });

async function openTurso(url, token) {
  const base = url.replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
  async function pipeline(requests) {
    let res, lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetch(base + '/v2/pipeline', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
          body: JSON.stringify({ requests: [...requests, { type: 'close' }] }),
          signal: AbortSignal.timeout(15000),
        });
        if (res.status < 500) break;
        lastErr = new Error('Database is unavailable (' + res.status + ')');
      } catch (e) { lastErr = e; }
      await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
      res = null;
    }
    if (!res) throw lastErr;
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error('Database request failed (' + res.status + '): ' + JSON.stringify(body)?.slice(0, 300));
    const out = body.results.slice(0, requests.length);
    for (const r of out) if (r.type === 'error') throw Object.assign(new Error(r.error?.message || 'Database error'), { code: r.error?.code });
    return out.map(r => r.response);
  }
  const rowsOf = result => result.rows.map(row => Object.fromEntries(result.cols.map((c, i) => [c.name, dec(row[i])])));
  const exec = async (sql, args) => (await pipeline([{ type: 'execute', stmt: stmt(sql, args) }]))[0].result;

  // Create tables (one round trip).
  await pipeline(SCHEMA.map(sql => ({ type: 'execute', stmt: { sql } })));

  return {
    kind: 'turso',
    get: async (sql, ...a) => rowsOf(await exec(sql, a))[0],
    all: async (sql, ...a) => rowsOf(await exec(sql, a)),
    run: async (sql, ...a) => { const r = await exec(sql, a); return { changes: r.affected_row_count, lastInsertRowid: Number(r.last_insert_rowid) }; },
    // One atomic batch: BEGIN, each step only if the one before succeeded, COMMIT, else ROLLBACK.
    async batch(steps) {
      const n = steps.length;
      const list = [{ stmt: { sql: 'BEGIN' } }];
      steps.forEach(([sql, ...a], i) => list.push({ stmt: stmt(sql, a), condition: { type: 'ok', step: i } }));
      list.push({ stmt: { sql: 'COMMIT' }, condition: { type: 'ok', step: n } });
      list.push({ stmt: { sql: 'ROLLBACK' }, condition: { type: 'not', cond: { type: 'ok', step: n + 1 } } });
      const [resp] = await pipeline([{ type: 'batch', batch: { steps: list } }]);
      const err = resp.result.step_errors.find(Boolean);
      if (err) throw Object.assign(new Error(err.message || 'Database error'), { code: err.code });
    },
  };
}

export async function openDb({ file, tursoUrl, tursoToken } = {}) {
  if (tursoUrl) return openTurso(tursoUrl, tursoToken);
  return openLocal(file);
}
