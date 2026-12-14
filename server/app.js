// The Sidequest API and web server.
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openDb } from './db.js';
import { CATALOG, CATS, RARITY, byId } from './quests.js';
import * as G from './game.js';
import { askQuestMaster } from './questmaster.js';
import { HttpError, fail, send, readJson, parseCookies, cookie, serveFile, limiter } from './http.js';

const SESSION_DAYS = 60;
const id = (n = 12) => randomBytes(n).toString('base64url');
const sha = s => createHash('sha256').update(s).digest('hex');
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
function checkPassword(pw, stored) {
  const [, salt, key] = stored.split('$');
  const want = Buffer.from(key, 'base64');
  const got = scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(want, got);
}
const validTz = tz => { if (typeof tz !== 'string' || !tz) return false; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export function createApp(opts = {}) {
  const dataDir = resolve(opts.dataDir || process.env.DATA_DIR || './data');
  const uploads = join(dataDir, 'uploads');
  mkdirSync(uploads, { recursive: true });
  const db = openDb(opts.dbFile || join(dataDir, 'sidequest.db'));
  const publicDir = resolve(opts.publicDir || new URL('../public', import.meta.url).pathname);
  const secureCookies = opts.secureCookies ?? process.env.COOKIE_SECURE === 'true';
  const qm = opts.questMaster ?? (process.env.ANTHROPIC_API_KEY ? askQuestMaster : null);

  const authLimit = limiter(opts.authLimit ?? 20, 10 * 60e3);
  const qmLimit = limiter(20, 60 * 60e3);
  const joinLimit = limiter(30, 10 * 60e3);

  // ---------- helpers ----------
  const userRow = uid => db.get('SELECT * FROM users WHERE id = ?', uid);
  const publicUser = u => ({ id: u.id, username: u.username, displayName: u.display_name, avatar: u.avatar });
  const friendIds = uid => db.all(`SELECT CASE WHEN a = ? THEN b ELSE a END AS id FROM friendships WHERE status = 'accepted' AND (a = ? OR b = ?)`, uid, uid, uid).map(r => r.id);
  const areFriends = (x, y) => !!db.get(`SELECT 1 FROM friendships WHERE status = 'accepted' AND ((a = ? AND b = ?) OR (a = ? AND b = ?))`, x, y, y, x);
  const logOf = uid => db.all('SELECT * FROM completions WHERE user_id = ? ORDER BY ts', uid);
  const totalXP = uid => db.get('SELECT COALESCE(SUM(xp), 0) AS xp FROM completions WHERE user_id = ?', uid).xp;
  const today = u => G.dayKey(new Date(), u.tz);
  const customs = uid => db.all('SELECT id, data FROM custom_quests WHERE user_id = ? ORDER BY created_at', uid)
    .map(r => ({ ...JSON.parse(r.data), id: r.id, custom: true }));

  function stats(u) {
    const log = logOf(u.id);
    const xp = log.reduce((a, e) => a + e.xp, 0);
    const days = log.map(e => e.day);
    return { xp, ...G.level(xp), streak: G.streak(days, today(u)), bestStreak: G.bestStreak(days), completed: log.length, log };
  }

  function completionView(c, viewer) {
    const reacts = db.all('SELECT emoji, user_id FROM reactions WHERE completion_id = ?', c.id);
    const counts = {};
    for (const r of reacts) counts[r.emoji] = (counts[r.emoji] || 0) + 1;
    return {
      id: c.id, questId: c.quest_id, title: c.title, description: c.description, category: c.category, rarity: c.rarity,
      xp: c.xp, note: c.note, stars: c.stars, photo: c.photo ? `/api/photos/${c.photo}` : null, daily: !!c.daily, ai: !!c.ai,
      party: !!c.party_id, day: c.day, ts: c.ts, reactions: counts,
      mine: reacts.filter(r => r.user_id === viewer).map(r => r.emoji),
    };
  }

  // Validate a quest the browser sends (from the Quest Master).
  function cleanQuest(q) {
    const t = clean(q.t, 60);
    if (!t) fail(400, 'That quest needs a name.');
    return {
      id: 'ai-' + id(8), t, d: clean(q.d, 280),
      steps: Array.isArray(q.steps) ? q.steps.slice(0, 5).map(s => clean(s, 140)).filter(Boolean) : [],
      c: CATS.includes(q.c) ? q.c : 'Explore', r: RARITY[q.r] ? q.r : 'r',
      m: Math.max(5, Math.min(1440, Math.round(+q.m) || 60)), co: [0, 1, 2, 3].includes(+q.co) ? +q.co : 0,
      w: ['s', 'f', 'b'].includes(q.w) ? q.w : 'b', lo: ['i', 'o', 'b'].includes(q.lo) ? q.lo : 'b', en: [1, 2, 3].includes(+q.en) ? +q.en : 2,
      ai: true,
    };
  }

  // Quest Master quests are signed by the server, so a browser can't invent a 500 XP quest.
  const qmSecret = opts.secret || process.env.SESSION_SECRET || id(32);
  const sign = q => createHash('sha256').update(qmSecret + JSON.stringify(q)).digest('base64url');

  function activeList(uid) {
    return db.all('SELECT * FROM active WHERE user_id = ? ORDER BY created_at', uid).map(a => {
      const out = { id: a.id, quest: JSON.parse(a.quest), daily: !!a.daily, partyId: a.party_id, ts: a.created_at };
      if (a.party_id) out.party = partyView(a.party_id, uid);
      out.xp = G.questXP(out.quest.r, { daily: out.daily, party: out.party && out.party.members.length > 1 });
      return out;
    });
  }

  function partyView(pid, viewer) {
    const p = db.get('SELECT * FROM parties WHERE id = ?', pid);
    if (!p) return null;
    const members = db.all(`SELECT u.id, u.username, u.display_name, u.avatar FROM party_members m JOIN users u ON u.id = m.user_id WHERE m.party_id = ? ORDER BY m.joined_at`, pid);
    const done = new Set(db.all('SELECT user_id FROM completions WHERE party_id = ?', pid).map(r => r.user_id));
    return { id: p.id, code: members.some(m => m.id === viewer) ? p.code : undefined, quest: JSON.parse(p.quest), owner: p.owner_id,
      members: members.map(m => ({ ...publicUser(m), done: done.has(m.id) })) };
  }

  function resolveQuest(uid, body) {
    if (body.questId) {
      const q = byId.get(body.questId) || customs(uid).find(c => c.id === body.questId);
      if (!q) fail(404, 'That quest no longer exists.');
      return q;
    }
    if (body.quest && body.sig) {
      if (sign(body.quest) !== body.sig) fail(400, 'That quest could not be verified. Ask the Quest Master again.');
      return body.quest;
    }
    fail(400, 'Which quest?');
  }

  function savePhoto(dataUrl) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!m) fail(400, 'Photos must be JPEG, PNG or WebP.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 4 * 1024 * 1024) fail(413, 'That photo is too large.');
    const magic = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] }[m[1]];
    if (!magic.every((b, i) => buf[i] === b)) fail(400, 'That file is not a real image.');
    const name = id(16) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
    writeFileSync(join(uploads, name), buf);
    return name;
  }
  const removePhoto = name => { if (name) try { unlinkSync(join(uploads, name)); } catch {} };

  // ---------- routes ----------
  const routes = [];
  const route = (method, path, handler, { auth = true, limit } = {}) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, auth, limit });
  };

  function startSession(res, uid) {
    const token = id(32);
    db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), uid, Date.now() + SESSION_DAYS * 864e5);
    return { 'Set-Cookie': cookie('sq', token, { maxAge: SESSION_DAYS * 86400, secure: secureCookies }) };
  }

  route('POST', '/api/signup', async ({ body, res, ip }) => {
    authLimit('auth:' + ip);
    const username = clean(body.username, 24).toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(username)) fail(400, 'Usernames are 3 to 24 letters, numbers or underscores.');
    const pw = String(body.password || '');
    if (pw.length < 8 || pw.length > 200) fail(400, 'Use a password of at least 8 characters.');
    if (db.get('SELECT 1 FROM users WHERE username = ?', username)) fail(409, 'That username is taken.');
    const tz = validTz(body.tz) ? body.tz : 'UTC';
    const r = db.run('INSERT INTO users (username, display_name, pass_hash, tz, created_at) VALUES (?, ?, ?, ?, ?)',
      username, clean(body.displayName, 40) || username, hashPassword(pw), tz, Date.now());
    return [201, { ok: true }, startSession(res, Number(r.lastInsertRowid))];
  }, { auth: false });

  route('POST', '/api/login', async ({ body, res, ip }) => {
    authLimit('auth:' + ip);
    const u = db.get('SELECT * FROM users WHERE username = ?', clean(body.username, 24).toLowerCase());
    if (!u || !checkPassword(String(body.password || ''), u.pass_hash)) fail(401, 'That username and password don\'t match.');
    if (validTz(body.tz) && body.tz !== u.tz) db.run('UPDATE users SET tz = ? WHERE id = ?', body.tz, u.id);
    return [200, { ok: true }, startSession(res, u.id)];
  }, { auth: false });

  route('POST', '/api/logout', ({ token }) => {
    db.run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
    return [200, { ok: true }, { 'Set-Cookie': cookie('sq', '', { maxAge: 0, secure: secureCookies }) }];
  });

  route('GET', '/api/me', ({ user: u }) => {
    const s = stats(u);
    const day = today(u);
    const dq = G.dailyQuest(day);
    const dailyDone = !!db.get('SELECT 1 FROM completions WHERE user_id = ? AND daily = 1 AND day = ?', u.id, day);
    const active = activeList(u.id);
    const pending = db.get(`SELECT COUNT(*) AS n FROM friendships WHERE b = ? AND status = 'pending'`, u.id).n;
    return {
      user: { ...publicUser(u), tz: u.tz }, filters: G.normalizeFilters(JSON.parse(u.filters)),
      stats: { xp: s.xp, level: s.level, title: s.title, into: s.into, span: s.span, streak: s.streak, bestStreak: s.bestStreak, completed: s.completed },
      daily: { quest: dq, xp: G.questXP(dq.r, { daily: true }), done: dailyDone, active: active.some(a => a.daily) },
      active, maxActive: G.MAX_ACTIVE, questMaster: !!qm, pendingFriends: pending,
      achievements: G.achievements(s.log, u.tz), catalogSize: CATALOG.length,
    };
  });

  route('PATCH', '/api/me', ({ user: u, body }) => {
    if (body.displayName !== undefined) { const n = clean(body.displayName, 40); if (n) db.run('UPDATE users SET display_name = ? WHERE id = ?', n, u.id); }
    if (body.avatar !== undefined) { const a = clean(body.avatar, 8); if (a) db.run('UPDATE users SET avatar = ? WHERE id = ?', a, u.id); }
    if (body.tz !== undefined && validTz(body.tz)) db.run('UPDATE users SET tz = ? WHERE id = ?', body.tz, u.id);
    if (body.filters !== undefined) db.run('UPDATE users SET filters = ? WHERE id = ?', JSON.stringify(G.normalizeFilters(body.filters)), u.id);
    return { ok: true };
  });

  route('POST', '/api/me/delete', ({ user: u, body }) => {
    if (!checkPassword(String(body.password || ''), u.pass_hash)) fail(401, 'That password is not right.');
    for (const c of db.all('SELECT photo FROM completions WHERE user_id = ? AND photo IS NOT NULL', u.id)) removePhoto(c.photo);
    db.run('DELETE FROM users WHERE id = ?', u.id);
    return [200, { ok: true }, { 'Set-Cookie': cookie('sq', '', { maxAge: 0, secure: secureCookies }) }];
  });

  route('POST', '/api/roll', ({ user: u, body }) => {
    const f = G.normalizeFilters(body.filters);
    db.run('UPDATE users SET filters = ? WHERE id = ?', JSON.stringify(f), u.id);
    const recent = db.all('SELECT quest_id FROM completions WHERE user_id = ? ORDER BY ts DESC LIMIT 30', u.id).map(r => r.quest_id);
    const avoid = new Set([...recent, ...activeList(u.id).map(a => a.quest.id), ...(body.skip ? [String(body.skip)] : [])]);
    const pool = CATALOG.concat(customs(u.id));
    const q = G.roll(pool, f, avoid);
    return { quest: q, xp: q ? G.questXP(q.r) : 0, matches: pool.filter(x => G.matches(x, f)).length };
  });

  route('POST', '/api/quest-master', async ({ user: u, body }) => {
    if (!qm) fail(404, 'The Quest Master is not set up on this server.');
    qmLimit('qm:' + u.id);
    const f = G.normalizeFilters(body.filters || JSON.parse(u.filters));
    const raw = await qm(clean(body.prompt, 200) || 'anywhere, any vibe', f);
    const quest = cleanQuest({ ...raw, w: f.w, lo: f.lo, en: f.en });
    return { quest, sig: sign(quest), xp: G.questXP(quest.r) };
  });

  route('GET', '/api/quests/custom', ({ user: u }) => ({ quests: customs(u.id) }));
  route('POST', '/api/quests/custom', ({ user: u, body }) => {
    if (db.get('SELECT COUNT(*) AS n FROM custom_quests WHERE user_id = ?', u.id).n >= 200) fail(400, 'You have 200 quests of your own already.');
    const t = clean(body.t, 70);
    if (!t) fail(400, 'Give your quest a name.');
    const q = { t, d: clean(body.d, 200), c: CATS.includes(body.c) ? body.c : 'Explore', r: RARITY[body.r] ? body.r : 'c',
      m: [30, 90, 240, 1440].includes(+body.m) ? +body.m : 90, co: [0, 1, 2, 3].includes(+body.co) ? +body.co : 0, w: 'b', lo: 'b', en: 1 };
    const qid = 'c-' + id(8);
    db.run('INSERT INTO custom_quests (id, user_id, data, created_at) VALUES (?, ?, ?, ?)', qid, u.id, JSON.stringify(q), Date.now());
    return [201, { quest: { ...q, id: qid, custom: true } }];
  });
  route('DELETE', '/api/quests/custom/:id', ({ user: u, params }) => {
    db.run('DELETE FROM custom_quests WHERE id = ? AND user_id = ?', params.id, u.id);
    return { ok: true };
  });

  function addActive(uid, quest, { daily = false, partyId = null } = {}) {
    if (db.get('SELECT COUNT(*) AS n FROM active WHERE user_id = ?', uid).n >= G.MAX_ACTIVE) fail(409, `You can hold ${G.MAX_ACTIVE} quests at once. Finish or drop one first.`);
    if (!partyId && db.get('SELECT 1 FROM active WHERE user_id = ? AND json_extract(quest, \'$.id\') = ? AND party_id IS NULL', uid, quest.id)) fail(409, 'You already have that quest.');
    const aid = id(9);
    db.run('INSERT INTO active (id, user_id, quest, daily, party_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', aid, uid, JSON.stringify(quest), daily ? 1 : 0, partyId, Date.now());
    return aid;
  }

  route('POST', '/api/active', ({ user: u, body }) => {
    const quest = resolveQuest(u.id, body);
    let daily = false;
    if (body.daily) {
      const day = today(u);
      if (G.dailyQuest(day).id !== quest.id) fail(400, 'That isn\'t today\'s daily quest.');
      if (db.get('SELECT 1 FROM completions WHERE user_id = ? AND daily = 1 AND day = ?', u.id, day)) fail(409, 'You already did today\'s daily.');
      if (db.get('SELECT 1 FROM active WHERE user_id = ? AND daily = 1', u.id)) fail(409, 'Today\'s daily is already in your active quests.');
      daily = true;
    }
    return [201, { id: addActive(u.id, quest, { daily }) }];
  });

  route('DELETE', '/api/active/:id', ({ user: u, params }) => {
    const a = db.get('SELECT * FROM active WHERE id = ? AND user_id = ?', params.id, u.id);
    if (!a) fail(404, 'That quest isn\'t active.');
    db.tx(() => {
      db.run('DELETE FROM active WHERE id = ?', a.id);
      if (a.party_id) {
        db.run('DELETE FROM party_members WHERE party_id = ? AND user_id = ?', a.party_id, u.id);
        if (!db.get('SELECT 1 FROM party_members WHERE party_id = ?', a.party_id) && !db.get('SELECT 1 FROM completions WHERE party_id = ?', a.party_id))
          db.run('DELETE FROM parties WHERE id = ?', a.party_id);
      }
    });
    return { ok: true };
  });

  route('POST', '/api/active/:id/complete', ({ user: u, params, body }) => {
    const a = db.get('SELECT * FROM active WHERE id = ? AND user_id = ?', params.id, u.id);
    if (!a) fail(404, 'That quest isn\'t active.');
    const q = JSON.parse(a.quest);
    const day = today(u);
    if (a.daily && G.dailyQuest(day).id !== q.id) {
      // The daily expired at midnight: still completable, at normal XP.
      a.daily = 0;
    }
    const partySize = a.party_id ? db.get('SELECT COUNT(*) AS n FROM party_members WHERE party_id = ?', a.party_id).n : 0;
    const xp = G.questXP(q.r, { daily: !!a.daily, party: partySize > 1 });
    const before = stats(u);
    const doneBefore = new Set(G.achievements(before.log, u.tz).filter(x => x.done).map(x => x.id));
    const photo = body.photo ? savePhoto(body.photo) : null;
    const cid = id(10);
    const stars = Math.max(0, Math.min(5, Math.round(+body.stars) || 0));
    db.tx(() => {
      db.run(`INSERT INTO completions (id, user_id, quest_id, title, description, category, rarity, xp, note, stars, photo, daily, ai, party_id, day, ts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, cid, u.id, q.id, q.t, q.d || '', q.c, q.r, xp, clean(body.note, 280), stars, photo,
        a.daily ? 1 : 0, q.ai ? 1 : 0, a.party_id, day, Date.now());
      db.run('DELETE FROM active WHERE id = ?', a.id);
    });
    const after = stats(u);
    const unlocked = G.achievements(after.log, u.tz).filter(x => x.done && !doneBefore.has(x.id));
    return { completion: completionView(db.get('SELECT * FROM completions WHERE id = ?', cid), u.id), xp,
      levelUp: after.level > before.level ? { level: after.level, title: after.title } : null, unlocked };
  }, { limit: 6 * 1024 * 1024 });

  route('GET', '/api/journal', ({ user: u, url }) => {
    const before = +url.searchParams.get('before') || Date.now() + 1;
    const rows = db.all('SELECT * FROM completions WHERE user_id = ? AND ts < ? ORDER BY ts DESC LIMIT 30', u.id, before);
    const all = logOf(u.id);
    const byCat = {}; for (const e of all) byCat[e.category] = (byCat[e.category] || 0) + 1;
    const perDay = {}; for (const e of all) perDay[e.day] = (perDay[e.day] || 0) + 1;
    return { entries: rows.map(c => completionView(c, u.id)), byCategory: byCat, perDay, today: today(u) };
  });

  route('DELETE', '/api/completions/:id', ({ user: u, params }) => {
    const c = db.get('SELECT * FROM completions WHERE id = ? AND user_id = ?', params.id, u.id);
    if (!c) fail(404, 'Not found.');
    db.run('DELETE FROM completions WHERE id = ?', c.id);
    removePhoto(c.photo);
    return { ok: true };
  });

  route('GET', '/api/feed', ({ user: u, url }) => {
    const ids = [u.id, ...friendIds(u.id)];
    const before = +url.searchParams.get('before') || Date.now() + 1;
    const rows = db.all(`SELECT c.*, us.username, us.display_name, us.avatar FROM completions c JOIN users us ON us.id = c.user_id
      WHERE c.user_id IN (${ids.map(() => '?').join(',')}) AND c.ts < ? ORDER BY c.ts DESC LIMIT 30`, ...ids, before);
    return { entries: rows.map(r => ({ ...completionView(r, u.id), user: publicUser({ id: r.user_id, username: r.username, display_name: r.display_name, avatar: r.avatar }) })) };
  });

  const EMOJI = ['🔥', '😂', '🤯', '👏', '❤️'];
  route('POST', '/api/completions/:id/react', ({ user: u, params, body }) => {
    const c = db.get('SELECT user_id FROM completions WHERE id = ?', params.id);
    if (!c || (c.user_id !== u.id && !areFriends(u.id, c.user_id))) fail(404, 'Not found.');
    const e = EMOJI.includes(body.emoji) ? body.emoji : fail(400, 'Unknown reaction.');
    const had = db.get('SELECT 1 FROM reactions WHERE completion_id = ? AND user_id = ? AND emoji = ?', params.id, u.id, e);
    if (had) db.run('DELETE FROM reactions WHERE completion_id = ? AND user_id = ? AND emoji = ?', params.id, u.id, e);
    else db.run('INSERT INTO reactions (completion_id, user_id, emoji) VALUES (?, ?, ?)', params.id, u.id, e);
    return completionView(db.get('SELECT * FROM completions WHERE id = ?', params.id), u.id);
  });

  route('GET', '/api/photos/:name', ({ user: u, params, res }) => {
    const c = db.get('SELECT user_id FROM completions WHERE photo = ?', params.name);
    if (!c || (c.user_id !== u.id && !areFriends(u.id, c.user_id))) fail(404, 'Not found.');
    serveFile(res, uploads, params.name, { headers: { 'Cache-Control': 'private, max-age=86400' } });
    return null;
  });

  // ---------- friends ----------
  route('GET', '/api/friends', ({ user: u }) => {
    const rows = db.all(`SELECT f.a, f.b, f.status, us.id, us.username, us.display_name, us.avatar FROM friendships f
      JOIN users us ON us.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END WHERE f.a = ? OR f.b = ?`, u.id, u.id, u.id);
    const out = { friends: [], incoming: [], outgoing: [] };
    for (const r of rows) {
      const p = publicUser(r);
      if (r.status === 'accepted') { const x = totalXP(r.id); out.friends.push({ ...p, xp: x, ...G.level(x) }); }
      else (r.b === u.id ? out.incoming : out.outgoing).push(p);
    }
    out.friends.sort((x, y) => y.xp - x.xp);
    return out;
  });

  route('GET', '/api/users/search', ({ user: u, url }) => {
    const q = clean(url.searchParams.get('q'), 24).toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (q.length < 2) return { users: [] };
    return { users: db.all('SELECT id, username, display_name, avatar FROM users WHERE username LIKE ? AND id != ? ORDER BY length(username) LIMIT 10', q + '%', u.id).map(publicUser) };
  });

  route('POST', '/api/friends', ({ user: u, body }) => {
    const other = db.get('SELECT * FROM users WHERE username = ?', clean(body.username, 24).toLowerCase());
    if (!other || other.id === u.id) fail(404, 'No one by that username.');
    const existing = db.get('SELECT * FROM friendships WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', u.id, other.id, other.id, u.id);
    if (existing?.status === 'accepted') return { status: 'friends' };
    if (existing && existing.a === other.id) { db.run(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ?`, other.id, u.id); return { status: 'friends' }; }
    if (existing) return { status: 'pending' };
    db.run(`INSERT INTO friendships (a, b, status, created_at) VALUES (?, ?, 'pending', ?)`, u.id, other.id, Date.now());
    return [201, { status: 'pending' }];
  });
  route('POST', '/api/friends/:id/accept', ({ user: u, params }) => {
    const r = db.run(`UPDATE friendships SET status = 'accepted' WHERE a = ? AND b = ? AND status = 'pending'`, +params.id, u.id);
    if (!r.changes) fail(404, 'No request from them.');
    return { ok: true };
  });
  route('DELETE', '/api/friends/:id', ({ user: u, params }) => {
    db.run('DELETE FROM friendships WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', u.id, +params.id, +params.id, u.id);
    return { ok: true };
  });

  route('GET', '/api/leaderboard', ({ user: u }) => {
    const ids = [u.id, ...friendIds(u.id)];
    const since = Date.now() - 7 * 864e5;
    const rows = ids.map(i => {
      const p = userRow(i);
      const week = db.get('SELECT COALESCE(SUM(xp), 0) AS xp, COUNT(*) AS n FROM completions WHERE user_id = ? AND ts >= ?', i, since);
      const all = totalXP(i);
      const days = db.all('SELECT DISTINCT day FROM completions WHERE user_id = ?', i).map(r => r.day);
      return { ...publicUser(p), me: i === u.id, weekXP: week.xp, weekQuests: week.n, xp: all, level: G.level(all).level, streak: G.streak(days, G.dayKey(new Date(), p.tz)) };
    });
    rows.sort((a, b) => b.weekXP - a.weekXP || b.xp - a.xp);
    return { rows };
  });

  route('GET', '/api/users/:username', ({ user: u, params }) => {
    const p = db.get('SELECT * FROM users WHERE username = ?', params.username.toLowerCase());
    if (!p || (p.id !== u.id && !areFriends(u.id, p.id))) fail(404, 'You can see profiles of your friends.');
    const s = stats(p);
    return { user: publicUser(p), stats: { xp: s.xp, level: s.level, title: s.title, streak: s.streak, bestStreak: s.bestStreak, completed: s.completed },
      achievements: G.achievements(s.log, p.tz).filter(a => a.done),
      recent: s.log.slice(-12).reverse().map(c => completionView(c, u.id)) };
  });

  // ---------- parties ----------
  route('POST', '/api/parties', ({ user: u, body }) => {
    const a = db.get('SELECT * FROM active WHERE id = ? AND user_id = ?', String(body.activeId), u.id);
    if (!a) fail(404, 'Start from one of your active quests.');
    if (a.party_id) return { party: partyView(a.party_id, u.id) };
    if (a.daily) fail(400, 'Daily quests are solo. Pick another quest for a party.');
    const pid = id(9);
    let code;
    do { code = Array.from(randomBytes(6), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join(''); } while (db.get('SELECT 1 FROM parties WHERE code = ?', code));
    db.tx(() => {
      db.run('INSERT INTO parties (id, code, owner_id, quest, created_at) VALUES (?, ?, ?, ?, ?)', pid, code, u.id, a.quest, Date.now());
      db.run('INSERT INTO party_members (party_id, user_id, joined_at) VALUES (?, ?, ?)', pid, u.id, Date.now());
      db.run('UPDATE active SET party_id = ? WHERE id = ?', pid, a.id);
    });
    return [201, { party: partyView(pid, u.id) }];
  });

  route('POST', '/api/parties/join', ({ user: u, body }) => {
    joinLimit('join:' + u.id);
    const p = db.get('SELECT * FROM parties WHERE code = ?', clean(body.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (!p) fail(404, 'No party with that code.');
    if (db.get('SELECT 1 FROM party_members WHERE party_id = ? AND user_id = ?', p.id, u.id)) return { party: partyView(p.id, u.id) };
    if (db.get('SELECT 1 FROM completions WHERE party_id = ? AND user_id = ?', p.id, u.id)) fail(409, 'You already finished this one.');
    if (db.get('SELECT COUNT(*) AS n FROM party_members WHERE party_id = ?', p.id).n >= 8) fail(409, 'That party is full (8 people).');
    db.tx(() => {
      addActive(u.id, JSON.parse(p.quest), { partyId: p.id });
      db.run('INSERT INTO party_members (party_id, user_id, joined_at) VALUES (?, ?, ?)', p.id, u.id, Date.now());
    });
    return [201, { party: partyView(p.id, u.id) }];
  });

  route('GET', '/api/catalog', () => ({ quests: CATALOG, categories: CATS, rarity: RARITY }), { auth: false });
  route('GET', '/api/health', () => ({ ok: true }), { auth: false });

  // ---------- request handler ----------
  const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  };

  return {
    db,
    async handle(req, res) {
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      const url = new URL(req.url, 'http://local');
      const ip = (opts.trustProxy ?? process.env.TRUST_PROXY === 'true') ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress;
      try {
        if (!url.pathname.startsWith('/api/')) {
          if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed.');
          serveFile(res, publicDir, url.pathname, { fallback: 'index.html' });
          return;
        }
        const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
        if (!r) fail(404, 'Not found.');
        if (req.method !== 'GET') {
          const origin = req.headers.origin;
          if (origin && new URL(origin).host !== req.headers.host) fail(403, 'Cross-site requests are not allowed.');
        }
        const m = r.re.exec(url.pathname);
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const token = parseCookies(req.headers.cookie).sq || '';
        let user = null;
        if (token) {
          const s = db.get('SELECT * FROM sessions WHERE token_hash = ?', sha(token));
          if (s && s.expires_at > Date.now()) user = userRow(s.user_id);
        }
        if (r.auth && !user) fail(401, 'Sign in first.');
        const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readJson(req, r.limit) : {};
        const out = await r.handler({ req, res, url, params, body, user, token, ip });
        if (out === null) return;
        const [status, data, headers] = Array.isArray(out) ? out : [200, out];
        send(res, status, data, headers);
      } catch (e) {
        if (res.headersSent) return res.end();
        if (e instanceof HttpError) return send(res, e.status, { error: e.message });
        console.error(e);
        send(res, 500, { error: 'Something went wrong on our side.' });
      }
    },
  };
}
