// A small stand-in for Turso's HTTP API (/v2/pipeline), backed by a local SQLite file.
// It lets the test suite exercise the Turso code path without a network connection.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const dec = v => v.type === 'null' ? null : v.type === 'integer' ? BigInt(v.value) : v.type === 'float' ? Number(v.value)
  : v.type === 'blob' ? Buffer.from(v.base64, 'base64') : v.value;
const enc = v => v === null ? { type: 'null' } : typeof v === 'bigint' || Number.isInteger(v) ? { type: 'integer', value: String(v) }
  : typeof v === 'number' ? { type: 'float', value: v } : v instanceof Uint8Array ? { type: 'blob', base64: Buffer.from(v).toString('base64') } : { type: 'text', value: String(v) };

export function startFakeTurso(file, token) {
  const db = new DatabaseSync(file);
  const run = stmt => {
    const st = db.prepare(stmt.sql);
    st.setReadBigInts(true);
    const args = (stmt.args || []).map(dec);
    if (st.columns().length) {
      const cols = st.columns().map(c => ({ name: c.name, decltype: c.type }));
      const rows = st.all(...args).map(r => cols.map(c => enc(r[c.name])));
      return { cols, rows, affected_row_count: 0, last_insert_rowid: null };
    }
    const r = st.run(...args);
    return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid) };
  };
  const cond = (c, ok) => !c ? true : c.type === 'ok' ? ok[c.step] === true : c.type === 'error' ? ok[c.step] === false
    : c.type === 'not' ? !cond(c.cond, ok) : c.type === 'and' ? c.conds.every(x => cond(x, ok)) : c.conds.some(x => cond(x, ok));
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); return res.end('{"error":"unauthorized"}'); }
      if (req.url !== '/v2/pipeline') { res.writeHead(404); return res.end('{}'); }
      const results = JSON.parse(body).requests.map(r => {
        try {
          if (r.type === 'close') return { type: 'ok', response: { type: 'close' } };
          if (r.type === 'execute') return { type: 'ok', response: { type: 'execute', result: run(r.stmt) } };
          if (r.type === 'batch') {
            const ok = [], step_results = [], step_errors = [];
            for (const s of r.batch.steps) {
              if (!cond(s.condition, ok)) { ok.push(undefined); step_results.push(null); step_errors.push(null); continue; }
              try { step_results.push(run(s.stmt)); step_errors.push(null); ok.push(true); }
              catch (e) { step_results.push(null); step_errors.push({ message: e.message }); ok.push(false); }
            }
            return { type: 'ok', response: { type: 'batch', result: { step_results, step_errors } } };
          }
          return { type: 'error', error: { message: 'unknown request ' + r.type } };
        } catch (e) { return { type: 'error', error: { message: e.message, code: 'SQLITE_ERROR' } }; }
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ baton: null, base_url: null, results }));
    });
  });
  return new Promise(r => server.listen(0, () => r({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
