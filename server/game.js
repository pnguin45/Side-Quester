// Game rules: XP, levels, streaks, achievements, rolling and the daily quest.
// Everything here is pure (no database), so it is easy to test.
import { CATALOG, CATS, RARITY } from './quests.js';

export const PARTY_MULTIPLIER = 1.5;
export const DAILY_MULTIPLIER = 2;
export const MAX_ACTIVE = 3;

// XP needed to reach level L: 0, 100, 300, 600, 1000, ...
export const threshold = L => 50 * L * (L - 1);
const TITLES = ['Wanderer', 'Scout', 'Adventurer', 'Pathfinder', 'Trailblazer', 'Explorer', 'Voyager', 'Daredevil',
  'Ranger', 'Hero', 'Champion', 'Vanguard', 'Mythic', 'Legend', 'Living Legend'];

export function level(xp) {
  let L = 1;
  while (xp >= threshold(L + 1)) L++;
  return { level: L, into: xp - threshold(L), span: threshold(L + 1) - threshold(L), title: TITLES[Math.min(TITLES.length - 1, L - 1)] };
}

export function questXP(rarity, { daily = false, party = false } = {}) {
  let xp = (RARITY[rarity] || RARITY.c).xp;
  if (daily) xp *= DAILY_MULTIPLIER;
  if (party) xp = Math.round(xp * PARTY_MULTIPLIER);
  return xp;
}

// A day key like 2026-12-14 in the user's own time zone.
export function dayKey(date, tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
const prevDay = k => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// Current streak: consecutive days ending today, or yesterday if today has nothing yet.
export function streak(days, today) {
  const set = new Set(days);
  let d = set.has(today) ? today : prevDay(today), n = 0;
  while (set.has(d)) { n++; d = prevDay(d); }
  return n;
}
export function bestStreak(days) {
  const sorted = [...new Set(days)].sort();
  let best = 0, run = 0, prev = null;
  for (const k of sorted) { run = prev && prevDay(k) === prev ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}

export function matches(q, f) {
  return q.m <= f.time && q.co <= f.cost &&
    (f.w === 'b' || q.w === 'b' || q.w === f.w) &&
    (f.lo === 'b' || q.lo === 'b' || q.lo === f.lo) &&
    q.en <= f.en && f.cats.includes(q.c);
}

export function normalizeFilters(f = {}) {
  const pick = (v, ok, d) => ok.includes(v) ? v : d;
  const cats = Array.isArray(f.cats) ? f.cats.filter(c => CATS.includes(c)) : CATS;
  return {
    time: pick(+f.time, [30, 90, 240, 1440], 90), cost: pick(+f.cost, [0, 1, 2, 3], 1),
    w: pick(f.w, ['s', 'f', 'b'], 'b'), lo: pick(f.lo, ['i', 'o', 'b'], 'b'), en: pick(+f.en, [1, 2, 3], 2),
    cats: cats.length ? cats : CATS,
  };
}

// Weighted by rarity, avoiding quests done recently when there's anything else.
export function roll(pool, filters, avoid = new Set(), rand = Math.random) {
  const ok = pool.filter(q => matches(q, filters));
  if (!ok.length) return null;
  const fresh = ok.filter(q => !avoid.has(q.id));
  const P = fresh.length ? fresh : ok;
  const total = P.reduce((a, q) => a + RARITY[q.r].weight, 0);
  let x = rand() * total;
  for (const q of P) { x -= RARITY[q.r].weight; if (x <= 0) return q; }
  return P[P.length - 1];
}

// Same daily quest for everyone on the same calendar day.
const DAILY_POOL = CATALOG.filter(q => q.m <= 240 && q.co <= 1 && q.r !== 'l');
export function dailyQuest(day) {
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return DAILY_POOL[h % DAILY_POOL.length];
}

// Achievements from a user's completions: [{id, icon, name, desc, have, goal, done}]
export function achievements(log, tz) {
  const n = log.length, count = p => log.filter(p).length;
  const cat = c => count(e => e.category === c);
  const hours = log.map(e => +new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', hour: 'numeric', hourCycle: 'h23' }).format(new Date(e.ts)));
  const best = bestStreak(log.map(e => e.day));
  const list = [
    ['first', '🥾', 'First steps', 'Complete your first quest', n, 1],
    ['ten', '🗺️', 'Regular', 'Complete 10 quests', n, 10],
    ['fifty', '🏔️', 'Veteran', 'Complete 50 quests', n, 50],
    ['hundred', '👑', 'Centurion', 'Complete 100 quests', n, 100],
    ['s3', '🔥', 'On a roll', '3-day streak', best, 3],
    ['s7', '☄️', 'Unstoppable', '7-day streak', best, 7],
    ['s30', '🌋', 'Way of life', '30-day streak', best, 30],
    ['all', '🌈', 'Renaissance', 'Try every category', new Set(log.map(e => e.category)).size, CATS.length],
    ['rare', '💎', 'Rare find', 'Complete a rare quest', count(e => e.rarity === 'r'), 1],
    ['epic', '🔮', 'Epic tale', 'Complete 3 epic quests', count(e => e.rarity === 'e'), 3],
    ['legend', '🌟', 'Legendary', 'Complete a legendary quest', count(e => e.rarity === 'l'), 1],
    ['daily', '☀️', 'Daily devotee', 'Complete 7 daily quests', count(e => e.daily), 7],
    ['party', '🎉', 'Party animal', 'Finish 5 party quests', count(e => e.party_id), 5],
    ['photo', '📸', 'Proof or it didn\'t happen', 'Add photos to 10 quests', count(e => e.photo), 10],
    ['social', '🫶', 'Social butterfly', '10 social quests', cat('Social'), 10],
    ['kind', '💌', 'Good egg', '10 kindness quests', cat('Kindness'), 10],
    ['nature', '🌲', 'Wild one', '10 nature quests', cat('Nature'), 10],
    ['chaos', '🎲', 'Agent of chaos', '5 chaos quests', cat('Chaos'), 5],
    ['early', '🌅', 'Early bird', 'Finish a quest before 8 a.m.', hours.filter(h => h < 8).length, 1],
    ['owl', '🦉', 'Night owl', 'Finish a quest after 10 p.m.', hours.filter(h => h >= 22).length, 1],
    ['story', '✍️', 'Storyteller', 'Write notes on 10 quests', count(e => (e.note || '').trim().length >= 10), 10],
    ['ai', '✨', 'Summoner', 'Finish a Quest Master quest', count(e => e.ai), 1],
  ];
  return list.map(([id, icon, name, desc, have, goal]) => ({ id, icon, name, desc, have: Math.min(have, goal), goal, done: have >= goal }));
}
