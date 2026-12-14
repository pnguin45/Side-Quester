import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { startFakeTurso } from './fake-turso.js';
import * as G from '../server/game.js';
import { CATALOG } from '../server/quests.js';

// Set TEST_BACKEND=turso to run every test through the Turso (HTTP) database code path.
const TURSO = process.env.TEST_BACKEND === 'turso';
let server, base, dir, fake;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sq-'));
  if (TURSO) fake = await startFakeTurso(join(dir, 'sidequest.db'), 'test-token');
  const app = await createApp({
    dataDir: dir, authLimit: 1000,
    ...(TURSO ? { tursoUrl: fake.url, tursoToken: 'test-token' } : {}),
    questMaster: async () => ({ t: 'Bench poet', d: 'Write a haiku on three benches.', steps: ['Find a bench', 'Write'], m: 40, co: 0, c: 'Creative', r: 'e' }),
  });
  server = createServer((q, s) => app.handle(q, s));
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake?.close(); rmSync(dir, { recursive: true, force: true }); });

function client() {
  let jar = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) jar = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { get: p => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b), del: p => call('DELETE', p) };
}
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('game rules', () => {
  assert.deepEqual([0, 99, 100, 299, 300, 600, 4500].map(x => G.level(x).level), [1, 1, 2, 2, 3, 4, 10]);
  assert.equal(G.questXP('r', { daily: true }), 200);
  assert.equal(G.questXP('c', { party: true }), 75);
  assert.equal(G.streak(['2026-12-12', '2026-12-13'], '2026-12-14'), 2);
  assert.equal(G.streak(['2026-12-12', '2026-12-14'], '2026-12-14'), 1);
  assert.equal(G.streak(['2026-12-10'], '2026-12-14'), 0);
  assert.equal(G.bestStreak(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-03']), 3);
  assert.equal(G.dayKey(new Date('2026-12-14T03:00:00Z'), 'America/Chicago'), '2026-12-13');
  const f = G.normalizeFilters({ time: 30, cost: 0, w: 's', lo: 'i', en: 1, cats: ['Learn'] });
  for (let i = 0; i < 200; i++) { const q = G.roll(CATALOG, f); assert.ok(!q || G.matches(q, f)); }
});

test('signup, login and validation', async () => {
  const a = client();
  assert.equal((await a.get('/api/me')).status, 401);
  assert.equal((await a.post('/api/signup', { username: 'x', password: 'longenough' })).status, 400);
  assert.equal((await a.post('/api/signup', { username: 'alex', password: 'short' })).status, 400);
  assert.equal((await a.post('/api/signup', { username: 'alex', password: 'correct horse', displayName: 'Alex', tz: 'America/Chicago' })).status, 201);
  assert.equal((await a.post('/api/signup', { username: 'ALEX', password: 'correct horse' })).status, 409);
  const me = await a.get('/api/me');
  assert.equal(me.body.user.username, 'alex');
  assert.equal(me.body.stats.level, 1);
  const b = client();
  assert.equal((await b.post('/api/login', { username: 'alex', password: 'wrong password' })).status, 401);
  assert.equal((await b.post('/api/login', { username: 'Alex', password: 'correct horse' })).status, 200);
  assert.equal((await b.post('/api/logout')).status, 200);
  assert.equal((await b.get('/api/me')).status, 401);
});

test('rejects non-JSON and cross-site writes', async () => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=a' });
  assert.equal(r.status, 415);
  const r2 = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
  assert.equal(r2.status, 403);
});

test('roll, accept, complete with photo, levels and achievements', async () => {
  const a = client();
  await a.post('/api/signup', { username: 'sam', password: 'correct horse', tz: 'UTC' });
  const roll = await a.post('/api/roll', { filters: { time: 1440, cost: 3, w: 'b', lo: 'b', en: 3 } });
  assert.ok(roll.body.quest && roll.body.matches === CATALOG.length);
  const acc = await a.post('/api/active', { questId: roll.body.quest.id });
  assert.equal(acc.status, 201);
  assert.equal((await a.post('/api/active', { questId: roll.body.quest.id })).status, 409);
  assert.equal((await a.post('/api/active/' + acc.body.id + '/complete', { photo: 'data:image/png;base64,AAAA' })).status, 400);
  const done = await a.post('/api/active/' + acc.body.id + '/complete', { note: 'It was <b>great</b>', stars: 9, photo: PNG });
  assert.equal(done.status, 200);
  assert.equal(done.body.completion.stars, 5);
  assert.equal(done.body.completion.note, 'It was <b>great</b>');
  assert.ok(done.body.unlocked.some(x => x.id === 'first'));
  assert.ok(done.body.unlocked.some(x => x.id === 'photo') === false);
  const photo = await fetch(base + done.body.completion.photo, { headers: { cookie: '' } });
  assert.equal(photo.status, 401);
  const me = await a.get('/api/me');
  assert.equal(me.body.stats.completed, 1);
  assert.equal(me.body.stats.xp, done.body.xp);
  assert.equal(me.body.active.length, 0);
  // max three active
  const ids = CATALOG.slice(0, 4).map(q => q.id);
  for (const q of ids.slice(0, 3)) assert.equal((await a.post('/api/active', { questId: q })).status, 201);
  assert.equal((await a.post('/api/active', { questId: ids[3] })).status, 409);
});

test('daily quest rules', async () => {
  const a = client();
  await a.post('/api/signup', { username: 'dana', password: 'correct horse', tz: 'Asia/Tokyo' });
  const me = (await a.get('/api/me')).body;
  const wrong = CATALOG.find(q => q.id !== me.daily.quest.id);
  assert.equal((await a.post('/api/active', { questId: wrong.id, daily: true })).status, 400);
  const acc = await a.post('/api/active', { questId: me.daily.quest.id, daily: true });
  assert.equal(acc.status, 201);
  const done = await a.post('/api/active/' + acc.body.id + '/complete', {});
  assert.equal(done.body.xp, me.daily.xp);
  assert.equal((await a.post('/api/active', { questId: me.daily.quest.id, daily: true })).status, 409);
  assert.equal((await a.get('/api/me')).body.daily.done, true);
});

test('friends, feed, reactions, photos, leaderboard, profiles', async () => {
  const a = client(), b = client(), c = client();
  await a.post('/api/signup', { username: 'ana', password: 'correct horse' });
  await b.post('/api/signup', { username: 'ben', password: 'correct horse' });
  await c.post('/api/signup', { username: 'cal', password: 'correct horse' });
  const acc = await b.post('/api/active', { questId: CATALOG[0].id });
  const done = await b.post('/api/active/' + acc.body.id + '/complete', { note: 'Ben did it', photo: PNG });
  const cid = done.body.completion.id;
  // not friends yet: no access
  assert.equal((await a.get('/api/users/ben')).status, 404);
  assert.equal((await a.post(`/api/completions/${cid}/react`, { emoji: '🔥' })).status, 404);
  assert.equal((await a.get(done.body.completion.photo)).status, 404);
  assert.equal((await a.get('/api/feed')).body.entries.length, 0);
  // request and accept
  assert.equal((await a.post('/api/friends', { username: 'ben' })).body.status, 'pending');
  const inc = (await b.get('/api/friends')).body.incoming;
  assert.equal(inc[0].username, 'ana');
  assert.equal((await c.post(`/api/friends/${inc[0].id}/accept`)).status, 404);
  assert.equal((await b.post(`/api/friends/${inc[0].id}/accept`)).status, 200);
  assert.equal((await a.get('/api/feed')).body.entries[0].note, 'Ben did it');
  const r = await a.post(`/api/completions/${cid}/react`, { emoji: '🔥' });
  assert.deepEqual(r.body.reactions, { '🔥': 1 });
  assert.equal((await a.post(`/api/completions/${cid}/react`, { emoji: '🔥' })).body.reactions['🔥'], undefined);
  const ph = await fetch(base + done.body.completion.photo, { headers: { cookie: '' } });
  assert.equal(ph.status, 401);
  assert.equal((await a.get('/api/users/ben')).body.stats.completed, 1);
  const lb = (await a.get('/api/leaderboard')).body.rows;
  assert.equal(lb[0].username, 'ben');
  assert.equal(lb.length, 2);
  // cal still cannot see ben
  assert.equal((await c.get('/api/feed')).body.entries.length, 0);
  // search
  assert.deepEqual((await c.get('/api/users/search?q=be')).body.users.map(u => u.username), ['ben']);
  // unfriend
  await a.del('/api/friends/' + lb[0].id);
  assert.equal((await a.get('/api/feed')).body.entries.length, 0);
});

test('party quests give everyone bonus XP', async () => {
  const a = client(), b = client();
  await a.post('/api/signup', { username: 'pia', password: 'correct horse' });
  await b.post('/api/signup', { username: 'quin', password: 'correct horse' });
  const q = CATALOG.find(x => x.r === 'r');
  const acc = await a.post('/api/active', { questId: q.id });
  const party = (await a.post('/api/parties', { activeId: acc.body.id })).body.party;
  assert.match(party.code, /^[A-Z2-9]{6}$/);
  assert.equal((await b.post('/api/parties/join', { code: 'NOPE00' })).status, 404);
  const joined = await b.post('/api/parties/join', { code: party.code.toLowerCase() });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.party.members.length, 2);
  const bActive = (await b.get('/api/me')).body.active[0];
  assert.equal(bActive.xp, 150);
  const done = await b.post(`/api/active/${bActive.id}/complete`, {});
  assert.equal(done.body.xp, 150);
  const aActive = (await a.get('/api/me')).body.active[0];
  assert.deepEqual(aActive.party.members.map(m => m.done), [false, true]);
  // Joining again after finishing doesn't hand out the quest a second time.
  await b.post('/api/parties/join', { code: party.code });
  assert.equal((await b.get('/api/me')).body.active.length, 0);
});

test('quest master quests are signed', async () => {
  const a = client();
  await a.post('/api/signup', { username: 'quinn', password: 'correct horse' });
  const r = await a.post('/api/quest-master', { prompt: 'rainy day' });
  assert.equal(r.body.quest.t, 'Bench poet');
  assert.equal((await a.post('/api/active', { quest: { ...r.body.quest, r: 'l' }, sig: r.body.sig })).status, 400);
  const acc = await a.post('/api/active', { quest: r.body.quest, sig: r.body.sig });
  assert.equal(acc.status, 201);
  const done = await a.post(`/api/active/${acc.body.id}/complete`, {});
  assert.equal(done.body.xp, 200);
  assert.ok(done.body.unlocked.some(x => x.id === 'ai'));
});

test('custom quests and account deletion', async () => {
  const a = client();
  await a.post('/api/signup', { username: 'rae', password: 'correct horse' });
  const raeId = (await a.get('/api/me')).body.user.id;
  const c = await a.post('/api/quests/custom', { t: 'Gelato tour', d: 'Every flavor', c: 'Food', r: 'e' });
  assert.equal(c.status, 201);
  const roll = await a.post('/api/roll', { filters: { time: 90, cost: 0, w: 'b', lo: 'b', en: 1, cats: ['Food'] } });
  assert.ok(roll.body.matches >= 1);
  const acc = await a.post('/api/active', { questId: c.body.quest.id });
  await a.post(`/api/active/${acc.body.id}/complete`, { photo: PNG });
  assert.equal((await a.post('/api/me/delete', { password: 'nope nope' })).status, 401);
  assert.equal((await a.post('/api/me/delete', { password: 'correct horse' })).status, 200);
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(join(dir, 'sidequest.db'));
  for (const t of ['photos', 'completions', 'active', 'custom_quests', 'sessions']) assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).get(raeId).n, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'rae'").get().n, 0);
  raw.close();
  assert.equal((await a.get('/api/me')).status, 401);
});

test('serves the app and blocks path traversal', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  const t = await fetch(base + '/..%2f..%2fpackage.json');
  assert.ok(!(await t.text()).includes('"name": "sidequest"'));
});

test('a failed batch changes nothing, on both backends', async () => {
  const { openDb } = await import('../server/db.js');
  const d2 = mkdtempSync(join(tmpdir(), 'sqb-'));
  const f = await startFakeTurso(join(d2, 't.db'), 'tok');
  for (const db of [await openDb({ file: join(d2, 'l.db') }), await openDb({ tursoUrl: f.url, tursoToken: 'tok' })]) {
    await db.run(`INSERT INTO custom_quests (id, user_id, data, created_at) VALUES ('x', 1, '{}', 1)`);
    await assert.rejects(db.batch([
      [`INSERT INTO custom_quests (id, user_id, data, created_at) VALUES ('y', 1, '{}', 1)`],
      [`INSERT INTO custom_quests (id, user_id, data, created_at) VALUES ('x', 1, '{}', 1)`],
    ]));
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM custom_quests')).n, 1, db.kind);
    const blob = Buffer.from([0, 1, 2, 255]);
    await db.run('INSERT INTO photos (name, user_id, mime, data) VALUES (?, ?, ?, ?)', 'p', 7, 'image/png', blob);
    assert.deepEqual((await db.get('SELECT data, user_id FROM photos')).data, blob, db.kind);
  }
  f.close(); rmSync(d2, { recursive: true, force: true });
});
