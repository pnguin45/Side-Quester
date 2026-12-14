// Sidequest web client. No framework, no build step.
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } };

const RAR = { c: ['Common', 'var(--c)'], r: ['Rare', 'var(--r)'], e: ['Epic', 'var(--e)'], l: ['Legendary', 'var(--l)'] };
const CATS = ['Explore', 'Food', 'Social', 'Creative', 'Kindness', 'Challenge', 'Nature', 'Learn', 'Chaos'];
const ICON = { Explore: '🧭', Food: '🍜', Social: '🫶', Creative: '🎨', Kindness: '💌', Challenge: '⚔️', Nature: '🌲', Learn: '📚', Chaos: '🎲' };
const COST = ['Free', 'Under $10', 'Under $30', '$30+'];
const EMOJI = ['🔥', '😂', '🤯', '👏', '❤️'];
const AVATARS = ['🧭', '🦊', '🐸', '🦉', '🐙', '🦄', '🐢', '🐝', '🌵', '🍄', '🚀', '⚡', '🌈', '🎸', '🛹', '🏕️'];
const fmtMin = m => m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 30) / 2} hr` : 'all day';
const withTxt = w => w === 's' ? 'Solo' : w === 'f' ? 'With friends' : 'Solo or friends';
const ago = ts => {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' hr ago';
  if (s < 7 * 86400) return Math.floor(s / 86400) + (s < 2 * 86400 ? ' day ago' : ' days ago');
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

// ---------- API ----------
async function api(method, path, body) {
  if (method === 'POST' || method === 'PATCH') body ??= {};
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let data = null; try { data = await res.json(); } catch {}
  if (res.status === 401 && path !== '/api/login') { state.me = null; render(); }
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

// ---------- state ----------
const state = { me: null, rolled: null, rolledSig: null, rolledXP: 0, matches: null, filters: null, authMode: 'in', pendingJoin: null };
try { state.pendingJoin = sessionStorage.getItem('sq-join'); } catch {}

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }

// ---------- routing ----------
const route = () => location.pathname;
function go(path) { if (path !== location.pathname) history.pushState({}, '', path); render(); window.scrollTo(0, 0); }
addEventListener('popstate', render);
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-nav]');
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute('href')); }
});

async function loadMe() {
  try { state.me = await api('GET', '/api/me'); state.filters ??= state.me.filters; }
  catch (e) { if (e.status !== 401) throw e; state.me = null; }
}

async function render() {
  const path = route();
  const m = /^\/join\/([A-Za-z0-9]+)$/.exec(path);
  if (m) { state.pendingJoin = m[1].toUpperCase(); try { sessionStorage.setItem('sq-join', state.pendingJoin); } catch {} history.replaceState({}, '', '/'); }
  if (!state.me) return renderAuth();
  if (state.pendingJoin) {
    const code = state.pendingJoin; state.pendingJoin = null; try { sessionStorage.removeItem('sq-join'); } catch {}
    try { const r = await api('POST', '/api/parties/join', { code }); await loadMe(); toast(`You joined the party for "${r.party.quest.t}".`); }
    catch (e) { toast(e.message); }
  }
  shell();
  const p = route();
  if (p === '/feed') return viewFeed();
  if (p === '/friends') return viewFriends();
  if (p === '/me') return viewMe();
  const u = /^\/u\/([a-z0-9_]+)$/.exec(p);
  if (u) return viewProfile(u[1]);
  return viewQuest();
}

// ---------- auth ----------
function renderAuth() {
  const up = state.authMode === 'up';
  $('#app').innerHTML = `<div class="auth"><div class="box">
    <h1>SIDE<span style="color:var(--xp)">QUEST</span></h1>
    <p class="lede">${state.pendingJoin ? 'A friend invited you to a party quest. Sign in or make an account to join.' : 'Real-life side quests with your friends. Roll one, go do it, level up.'}</p>
    <form id="af" novalidate>
      <h2>${up ? 'Make an account' : 'Welcome back'}</h2>
      <div class="field"><label for="un">Username</label><input id="un" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24" required></div>
      ${up ? '<div class="field"><label for="dn">Display name</label><input id="dn" autocomplete="nickname" maxlength="40" placeholder="What friends see"></div>' : ''}
      <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="8" required></div>
      <p class="err" id="aerr" role="alert"></p>
      <button class="go" style="min-height:52px">${up ? 'Start questing' : 'Sign in'}</button>
    </form>
    <p class="switch">${up ? 'Already have an account?' : 'New here?'} <button class="link" id="sw">${up ? 'Sign in' : 'Make an account'}</button></p>
  </div></div>`;
  $('#sw').onclick = () => { state.authMode = up ? 'in' : 'up'; renderAuth(); };
  $('#af').onsubmit = async e => {
    e.preventDefault();
    const body = { username: $('#un').value.trim(), password: $('#pw').value, tz: tz() };
    if (up) body.displayName = $('#dn').value.trim();
    if (up && !/^[A-Za-z0-9_]{3,24}$/.test(body.username)) return $('#aerr').textContent = 'Usernames are 3 to 24 letters, numbers or underscores.';
    if (up && body.password.length < 8) return $('#aerr').textContent = 'Use a password of at least 8 characters.';
    const btn = e.submitter || $('#af button.go'); btn.disabled = true;
    try { await api('POST', up ? '/api/signup' : '/api/login', body); await loadMe(); render(); }
    catch (err) { $('#aerr').textContent = err.message; btn.disabled = false; }
  };
  $('#un').focus();
}

// ---------- shell ----------
function shell() {
  const s = state.me.stats;
  const p = route();
  const tab = (href, icon, label, dot) => `<a href="${href}" data-nav ${(p === href || (href === '/' && !['/feed', '/friends', '/me'].includes(p) && !p.startsWith('/u/'))) ? 'aria-current="page"' : ''}><span aria-hidden="true">${icon}</span>${label}${dot ? `<i class="dot">${dot}</i>` : ''}</a>`;
  if (!$('#main')) $('#app').innerHTML = `<header class="top"><div class="in" id="topin"></div></header><nav class="tabs" id="tabs" aria-label="Sections"></nav><main id="main"></main>`;
  $('#topin').innerHTML = `<div class="logo">SIDE<b>QUEST</b></div>
    <div class="lv"><div class="badge" aria-label="Level ${s.level}">${s.level}</div><div class="meta"><div><span>${esc(s.title)}</span><span>${s.into} / ${s.span} XP</span></div><div class="xpbar"><b style="width:${(s.into / s.span * 100).toFixed(1)}%"></b></div></div></div>
    <span class="streak" title="Day streak">🔥 ${s.streak}</span>`;
  $('#tabs').innerHTML = tab('/', '🎲', 'Quest') + tab('/feed', '📰', 'Feed') + tab('/friends', '🫶', 'Friends', state.me.pendingFriends || '') + tab('/me', esc(state.me.user.avatar), 'Me');
}
const main = html => { $('#main').innerHTML = html; };

// ---------- quest tab ----------
function qcard(q, { xp, flip, acts = '' }) {
  const [rn, col] = RAR[q.r] || RAR.c;
  return `<article class="qcard ${flip ? 'flip' : ''} ${q.r === 'l' ? 'l' : ''}" style="--rc:${col}">
    <span class="rar">${q.r === 'l' ? '★ ' : ''}${rn.toUpperCase()}${q.ai ? ' · QUEST MASTER' : q.custom ? ' · YOURS' : ''}</span>
    <h2>${esc(q.t)}</h2><p>${esc(q.d)}</p>${q.steps?.length ? `<ol>${q.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="meta2"><span class="xp">+${xp} XP</span><span>${ICON[q.c] || '🧭'} ${esc(q.c)}</span><span>⏱ ${fmtMin(q.m)}</span><span>${COST[q.co] ?? 'Free'}</span><span>${withTxt(q.w)}</span></div>${acts}</article>`;
}

function viewQuest() {
  const me = state.me, f = state.filters, d = me.daily;
  const seg = (k, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-f="${k}" data-v="${v}" aria-pressed="${String(f[k]) === String(v)}">${l}</button>`).join('')}</div>`;
  main(`<section class="hero">
    <div class="grid2">
      <div>
        <div class="daily"><span class="tag">☀️ TODAY'S DAILY · 2× XP</span><h3>${esc(d.quest.t)}</h3><p>${esc(d.quest.d)}</p>
          <div class="row">${d.done ? '<b style="color:var(--ok)">✓ Done today. A new one tomorrow.</b>' : d.active ? '<b>In your active quests</b>' : `<button class="go" id="takeDaily">Accept · ${d.xp} XP</button>`}
          <span class="small">${ICON[d.quest.c]} ${d.quest.c} · ${fmtMin(d.quest.m)} · ${COST[d.quest.co]}</span></div></div>
        ${me.questMaster ? `<div class="qm"><h3>✨ Ask the Quest Master</h3><form id="qmf"><label class="sr" for="qmi">Where are you and what's the vibe?</label><input id="qmi" maxlength="200" placeholder="rainy Sunday, small town, $5" autocomplete="off"><button>Summon</button></form><p class="st" id="qmst" aria-live="polite"></p></div>` : ''}
      </div>
      <div>
        <button class="yellow rollbtn" id="roll">🎲 ROLL A QUEST</button>
        <div class="mcount" id="mcount">${state.matches == null ? `${me.catalogSize}+ quests in the deck` : `${state.matches} quest${state.matches === 1 ? '' : 's'} match your filters`}</div>
        <details class="filt" ${innerWidth > 860 ? 'open' : ''}><summary>Filters: time, budget, who, where, energy</summary>
        <div class="filters" id="filters">
          <div class="fr"><span>Time</span>${seg('time', [[30, '30 min'], [90, '1–2 hrs'], [240, 'Afternoon'], [1440, 'All day']])}</div>
          <div class="fr"><span>Budget</span>${seg('cost', [[0, 'Free'], [1, '< $10'], [2, '< $30'], [3, 'Any']])}</div>
          <div class="fr"><span>With</span>${seg('w', [['s', 'Solo'], ['f', 'Friends'], ['b', 'Either']])}</div>
          <div class="fr"><span>Where</span>${seg('lo', [['i', 'Inside'], ['o', 'Outside'], ['b', 'Either']])}</div>
          <div class="fr"><span>Energy</span>${seg('en', [[1, 'Chill'], [2, 'Up for it'], [3, "Let's go"]])}</div>
          <div class="fr"><span>Types</span><div class="seg cats" role="group" aria-label="Quest types">${CATS.map(c => `<button type="button" data-cat="${c}" aria-pressed="${f.cats.includes(c)}">${ICON[c]} ${c}</button>`).join('')}</div></div>
        </div></details>
        <div id="rolled" aria-live="polite"></div>
      </div>
    </div>
  </section>
  <section class="sec"><h2>Active quests</h2><p class="lead">Hold up to ${me.maxActive} at once. Turn any of them into a party quest: friends who join get the quest too, and everyone earns 1.5× XP.</p>
    <div class="alist" id="alist"></div>
    <form class="join" id="joinf"><label class="sr" for="jc">Party code</label><input id="jc" class="inp" maxlength="8" placeholder="Party code" autocomplete="off"><button class="go">Join party</button></form>
  </section>`);
  drawRolled(false); drawActive();

  $('#filters').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.f) { const k = b.dataset.f; f[k] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    if (b.dataset.cat) {
      const c = b.dataset.cat; f.cats = f.cats.includes(c) ? f.cats.filter(x => x !== c) : [...f.cats, c];
      if (!f.cats.length) f.cats = [c];
      b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', f.cats.includes(x.dataset.cat)));
    }
    api('PATCH', '/api/me', { filters: f }).catch(() => {});
  };
  $('#roll').onclick = doRoll;
  $('#takeDaily') && ($('#takeDaily').onclick = () => accept({ questId: d.quest.id, daily: true }));
  $('#qmf') && ($('#qmf').onsubmit = summon);
  $('#joinf').onsubmit = async e => {
    e.preventDefault();
    const code = $('#jc').value.trim(); if (!code) return;
    try { const r = await api('POST', '/api/parties/join', { code }); await refresh(); toast(`You joined the party for "${r.party.quest.t}".`); }
    catch (err) { toast(err.message); }
  };
}

async function doRoll() {
  const btn = $('#roll'); btn.disabled = true;
  try {
    const r = await api('POST', '/api/roll', { filters: state.filters, skip: state.rolled?.id });
    state.matches = r.matches; $('#mcount').textContent = `${r.matches} quest${r.matches === 1 ? '' : 's'} match your filters`;
    state.rolled = r.quest; state.rolledSig = null; state.rolledXP = r.xp;
    drawRolled(true);
    if (innerWidth < 860) $('#rolled').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
  } catch (e) { toast(e.message); }
  btn.disabled = false;
}

function drawRolled(flip) {
  const box = $('#rolled'); if (!box) return;
  const q = state.rolled;
  if (state.matches === 0 && !q) { box.innerHTML = `<p class="empty" style="margin-top:16px;background:#ffffff1a;color:#fff">Nothing fits those filters. Loosen them, or add your own quest on the Me tab.</p>`; return; }
  if (!q) { box.innerHTML = ''; return; }
  const full = state.me.active.length >= state.me.maxActive;
  const has = state.me.active.some(a => a.quest.id === q.id && !a.partyId);
  box.innerHTML = qcard(q, { xp: state.rolledXP, flip, acts: `<div class="row">${has ? '<b>Accepted ✓</b>' : `<button class="go" id="accept" ${full ? 'disabled' : ''}>${full ? `${state.me.maxActive} quests active` : 'Accept quest'}</button>`}<button class="ghost" id="reroll">Reroll</button><button class="ghost" id="share">Share</button></div>` });
  $('#accept') && ($('#accept').onclick = () => accept(state.rolledSig ? { quest: q, sig: state.rolledSig } : { questId: q.id }));
  $('#reroll').onclick = doRoll;
  $('#share').onclick = () => share(`My side quest: ${q.t}. ${q.d}`, null);
}

async function summon(e) {
  e.preventDefault();
  const st = $('#qmst'), btn = $('#qmf button');
  btn.disabled = true; st.textContent = 'The Quest Master is thinking…';
  try {
    const r = await api('POST', '/api/quest-master', { prompt: $('#qmi').value.trim(), filters: state.filters });
    state.rolled = r.quest; state.rolledSig = r.sig; state.rolledXP = r.xp;
    st.textContent = 'A quest appears.'; drawRolled(true);
    $('#rolled').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
  } catch (err) { st.textContent = err.status === 429 ? err.message : 'The Quest Master went quiet. Try again, or roll one instead.'; }
  btn.disabled = false;
}

async function accept(body) {
  try { await api('POST', '/api/active', body); await refresh(); toast('Quest accepted. Go!'); }
  catch (e) { toast(e.message); }
}

async function refresh() {
  await loadMe(); if (!state.me) return render();
  shell();
  if (route() === '/') { const open = $('details.filt')?.open; viewQuest(); if (open != null) $('details.filt').open = open; }
}

function drawActive() {
  const A = state.me.active, box = $('#alist');
  if (!A.length) { box.innerHTML = '<p class="empty">No active quests. Roll one above.</p>'; return; }
  box.innerHTML = A.map(a => {
    const [rn, col] = RAR[a.quest.r] || RAR.c;
    const p = a.party;
    return `<div class="ac" style="--rc:${col}"><span class="rar" style="justify-self:start">${rn.toUpperCase()}${a.daily ? ' · DAILY' : ''}${p ? ' · PARTY' : ''}</span>
      <h3>${esc(a.quest.t)}</h3><p>${esc(a.quest.d)}</p>
      ${p ? `<div class="party"><div class="row" style="justify-content:space-between"><span class="small">Party code</span><span class="code">${esc(p.code)}</span></div>
        <div class="who">${p.members.map(m => `<span class="${m.done ? 'done' : ''}">${esc(m.avatar)} ${esc(m.displayName)}${m.done ? ' ✓' : ''}</span>`).join('')}</div>
        <button class="ghost" data-invite="${a.id}">Invite friends</button></div>` : ''}
      <span class="small">Accepted ${ago(a.ts)} · +${a.xp} XP${p && p.members.length < 2 ? ' (1.5× once a friend joins)' : ''}</span>
      <div class="row"><button class="go" data-done="${a.id}">Complete</button>${!p && !a.daily ? `<button class="ghost" data-party="${a.id}">Make it a party</button>` : ''}<button class="ghost" data-drop="${a.id}">Drop</button></div></div>`;
  }).join('');
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.done) return openComplete(A.find(a => a.id === b.dataset.done));
    if (b.dataset.drop) {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to drop'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Drop'; }, 3000); return; }
      try { await api('DELETE', '/api/active/' + b.dataset.drop); await refresh(); } catch (err) { toast(err.message); }
    }
    if (b.dataset.party) {
      try { const r = await api('POST', '/api/parties', { activeId: b.dataset.party }); await refresh(); invite(r.party); } catch (err) { toast(err.message); }
    }
    if (b.dataset.invite) invite(A.find(a => a.id === b.dataset.invite).party);
  };
}

function invite(p) {
  const url = `${location.origin}/join/${p.code}`;
  share(`Join my side quest on Sidequest: "${p.quest.t}". We both get 1.5× XP. ${url}`, url);
}
async function share(text, url) {
  try { if (navigator.share) { await navigator.share({ text, ...(url ? { url } : {}) }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Copied. Send it to a friend.'); } catch { toast('Copying is blocked here.'); }
}

// ---------- complete ----------
async function resizePhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  let img = bmp;
  if (!img) { img = new Image(); img.src = URL.createObjectURL(file); await img.decode(); }
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

function openComplete(a) {
  const dlg = $('#dlg'); let stars = 0, photo = null;
  dlg.innerHTML = `<form method="dialog" class="dl" id="cf"><h2>Quest complete?</h2><p style="margin:0;font-weight:800">${esc(a.quest.t)}</p>
    <div class="field"><label for="note">One line to remember it by</label><textarea id="note" maxlength="280" placeholder="What happened? Who was there? What surprised you?"></textarea></div>
    <div><span style="font-weight:800">How was it?</span><div class="rate" id="rate" role="group" aria-label="Rating"></div></div>
    <div class="pick"><label for="ph">📸 Add a photo</label><input id="ph" class="sr" type="file" accept="image/*"><span id="phv" class="small">Optional. Only you and your friends can see it.</span></div>
    <p class="err" id="cerr" role="alert"></p>
    <div class="row"><button class="go" value="ok" id="claim">Claim ${a.xp} XP</button><button class="ghost" value="cancel" formnovalidate>Not yet</button></div></form>`;
  const drawRate = () => $('#rate').innerHTML = [1, 2, 3, 4, 5].map(i => `<button type="button" data-s="${i}" class="${i <= stars ? 'on' : ''}" aria-label="${i} star${i > 1 ? 's' : ''}" aria-pressed="${i === stars}">★</button>`).join('');
  drawRate();
  $('#rate').onclick = e => { const s = e.target.closest('[data-s]'); if (s) { stars = +s.dataset.s; drawRate(); $(`[data-s="${stars}"]`).focus(); } };
  $('#ph').onchange = async () => {
    const f = $('#ph').files[0]; if (!f) return;
    $('#phv').textContent = 'Preparing photo…';
    try { photo = await resizePhoto(f); $('#phv').innerHTML = `<img src="${photo}" alt="Your photo">`; }
    catch { photo = null; $('#phv').textContent = 'That photo could not be read. Try another.'; }
  };
  $('#cf').onsubmit = async e => {
    if (e.submitter?.value !== 'ok') return;
    e.preventDefault();
    const btn = $('#claim'); btn.disabled = true; btn.textContent = 'Claiming…';
    try {
      const r = await api('POST', `/api/active/${a.id}/complete`, { note: $('#note').value.trim(), stars, photo });
      dlg.close(); await refresh(); celebrate(r);
    } catch (err) { $('#cerr').textContent = err.message; btn.disabled = false; btn.textContent = `Claim ${a.xp} XP`; }
  };
  dlg.showModal(); $('#note').focus();
}

function celebrate(r) {
  const c = $('#cele');
  c.hidden = false;
  c.innerHTML = `<div class="box"><b>+${r.xp} XP</b>${r.levelUp ? `<span>LEVEL UP! You're level ${r.levelUp.level}: ${esc(r.levelUp.title)}.</span>` : ''}${r.unlocked.length ? `<span>🏆 ${r.unlocked.map(u => esc(u.icon + ' ' + u.name)).join(', ')}</span>` : r.levelUp ? '' : '<span>Quest complete.</span>'}</div>`;
  if (!reduced()) {
    const cols = ['#ffd23f', '#ff9f1c', '#d6318a', '#2f8fe0', '#1f9d63', '#ffffff'];
    $('#conf').innerHTML = Array.from({ length: r.levelUp ? 120 : 60 }, () => `<i style="left:${Math.random() * 100}%;background:${cols[Math.floor(Math.random() * cols.length)]};animation-delay:${Math.random() * .4}s;animation-duration:${1.3 + Math.random()}s"></i>`).join('');
  }
  setTimeout(() => { c.hidden = true; $('#conf').innerHTML = ''; }, r.levelUp || r.unlocked.length ? 3400 : 2200);
}

// ---------- feed ----------
function post(e) {
  const [, col] = RAR[e.rarity] || RAR.c;
  const u = e.user || { ...state.me.user };
  return `<article class="post" style="--rc:${col}">
    <div class="hd"><span class="av" aria-hidden="true">${esc(u.avatar)}</span><div><b>${u.username === state.me.user.username ? 'You' : `<a href="/u/${esc(u.username)}" data-nav>${esc(u.displayName)}</a>`}</b><span class="small">${ago(e.ts)} · +${e.xp} XP${e.party ? ' · party' : ''}${e.daily ? ' · daily' : ''}</span></div></div>
    <div class="bd"><h3>${esc(e.title)}</h3><span class="small">${ICON[e.category] || ''} ${esc(e.category)} · ${(RAR[e.rarity] || RAR.c)[0]}</span>${e.stars ? ` <span class="stars" aria-label="${e.stars} stars">${'★'.repeat(e.stars)}</span>` : ''}${e.note ? `<p class="n">“${esc(e.note)}”</p>` : ''}</div>
    ${e.photo ? `<img src="${esc(e.photo)}" alt="Photo from ${esc(e.title)}" loading="lazy">` : ''}
    <div class="reacts" data-c="${e.id}" style="${e.photo ? 'padding-top:12px' : ''}">${EMOJI.map(x => `<button type="button" data-e="${x}" aria-pressed="${e.mine.includes(x)}" aria-label="React ${x}">${x}${e.reactions[x] ? ' ' + e.reactions[x] : ''}</button>`).join('')}</div>
  </article>`;
}
function wireReacts(root) {
  root.onclick = async ev => {
    const b = ev.target.closest('[data-e]'); if (!b) return;
    const wrap = b.closest('[data-c]');
    try {
      const v = await api('POST', `/api/completions/${wrap.dataset.c}/react`, { emoji: b.dataset.e });
      wrap.innerHTML = EMOJI.map(x => `<button type="button" data-e="${x}" aria-pressed="${v.mine.includes(x)}" aria-label="React ${x}">${x}${v.reactions[x] ? ' ' + v.reactions[x] : ''}</button>`).join('');
    } catch (e) { toast(e.message); }
  };
}
async function viewFeed() {
  main(`<section class="sec"><h2>Feed</h2><p class="lead">What you and your friends have been up to.</p><div class="feed" id="feed"><p class="empty">Loading…</p></div><div class="row" style="margin-top:14px"><button class="ghost" id="more" hidden>Load more</button></div></section>`);
  let before = '';
  const load = async () => {
    const r = await api('GET', '/api/feed' + (before ? '?before=' + before : ''));
    const box = $('#feed'); if (!box) return;
    if (!before) box.innerHTML = r.entries.length ? '' : `<p class="empty">Nothing here yet. Finish a quest, or <a href="/friends" data-nav>add friends</a> to see theirs.</p>`;
    box.insertAdjacentHTML('beforeend', r.entries.map(post).join(''));
    if (r.entries.length) before = r.entries[r.entries.length - 1].ts;
    $('#more').hidden = r.entries.length < 30;
  };
  wireReacts($('#feed'));
  $('#more').onclick = load;
  try { await load(); } catch (e) { toast(e.message); }
}

// ---------- friends ----------
async function viewFriends() {
  main(`<div class="grid2">
    <section class="sec"><h2>This week</h2><p class="lead">XP earned in the last 7 days.</p><ol class="lb" id="lb"><li>Loading…</li></ol></section>
    <section class="sec"><h2>Friends</h2>
      <form id="ff" class="row" style="margin-bottom:12px;flex-wrap:nowrap"><label class="sr" for="fq">Find people by username</label><input id="fq" class="inp" placeholder="Find by username" autocapitalize="none" spellcheck="false" autocomplete="off" maxlength="24"><button class="go">Add</button></form>
      <ul class="ul" id="fres" style="margin-bottom:12px"></ul>
      <div id="incoming"></div><ul class="ul" id="fl"></ul>
      <p class="small" style="margin-top:14px">Your username is <b>${esc(state.me.user.username)}</b>. Friends can see your feed posts, photos and profile.</p>
    </section></div>`);
  const draw = async () => {
    const [f, lb] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/leaderboard')]);
    $('#lb').innerHTML = lb.rows.map((r, i) => `<li class="${r.me ? 'me' : ''}"><span class="rk">${i + 1}</span><span class="av" aria-hidden="true">${esc(r.avatar)}</span><span>${r.me ? '<b>You</b>' : `<a href="/u/${esc(r.username)}" data-nav><b>${esc(r.displayName)}</b></a>`}<br><span class="small">Level ${r.level} · 🔥 ${r.streak}</span></span><span class="x">${r.weekXP} XP<small>${r.weekQuests} quest${r.weekQuests === 1 ? '' : 's'}</small></span></li>`).join('') +
      (lb.rows.length < 2 ? '<li><span></span><span></span><span class="small">Add friends to compete.</span><span></span></li>' : '');
    $('#incoming').innerHTML = f.incoming.length ? `<h3 style="margin:6px 0 8px">Requests</h3><ul class="ul" style="margin-bottom:14px">${f.incoming.map(u => `<li><span class="av">${esc(u.avatar)}</span><span class="nm"><b>${esc(u.displayName)}</b><small>@${esc(u.username)}</small></span><button class="go" data-acc="${u.id}">Accept</button><button class="ghost" data-rm="${u.id}">Ignore</button></li>`).join('')}</ul>` : '';
    $('#fl').innerHTML = [...f.friends.map(u => `<li><span class="av">${esc(u.avatar)}</span><span class="nm"><a href="/u/${esc(u.username)}" data-nav><b>${esc(u.displayName)}</b></a><small>@${esc(u.username)} · level ${u.level}</small></span><button class="ghost" data-rm="${u.id}" data-name="${esc(u.displayName)}">Remove</button></li>`),
      ...f.outgoing.map(u => `<li><span class="av">${esc(u.avatar)}</span><span class="nm"><b>${esc(u.displayName)}</b><small>@${esc(u.username)} · request sent</small></span><button class="ghost" data-rm="${u.id}">Cancel</button></li>`)].join('') || '<li class="empty">No friends yet. Find someone by username above.</li>';
    if (state.me.pendingFriends !== f.incoming.length) { state.me.pendingFriends = f.incoming.length; shell(); }
  };
  const box = $('#main');
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.acc) { await api('POST', `/api/friends/${b.dataset.acc}/accept`); toast('You\'re friends now.'); await draw(); }
      if (b.dataset.rm) {
        if (b.dataset.name && b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap to confirm'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Remove'; }, 3000); return; }
        await api('DELETE', `/api/friends/${b.dataset.rm}`); await draw();
      }
      if (b.dataset.add) { const r = await api('POST', '/api/friends', { username: b.dataset.add }); toast(r.status === 'friends' ? 'You\'re friends now.' : 'Request sent.'); $('#fres').innerHTML = ''; $('#fq').value = ''; await draw(); }
    } catch (err) { toast(err.message); }
  };
  let t;
  $('#fq').oninput = () => {
    clearTimeout(t);
    const q = $('#fq').value.trim();
    if (q.length < 2) { $('#fres').innerHTML = ''; return; }
    t = setTimeout(async () => {
      const r = await api('GET', '/api/users/search?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
      $('#fres').innerHTML = r.users.map(u => `<li><span class="av">${esc(u.avatar)}</span><span class="nm"><b>${esc(u.displayName)}</b><small>@${esc(u.username)}</small></span><button class="go" data-add="${esc(u.username)}">Add</button></li>`).join('') || '<li class="small">No one by that username.</li>';
    }, 250);
  };
  $('#ff').onsubmit = async e => {
    e.preventDefault(); const q = $('#fq').value.trim(); if (!q) return;
    try { const r = await api('POST', '/api/friends', { username: q }); toast(r.status === 'friends' ? 'You\'re friends now.' : 'Request sent.'); $('#fq').value = ''; $('#fres').innerHTML = ''; await draw(); }
    catch (err) { toast(err.message); }
  };
  try { await draw(); } catch (e) { toast(e.message); }
}

async function viewProfile(username) {
  main('<p class="empty">Loading…</p>');
  try {
    const p = await api('GET', '/api/users/' + username);
    main(`<section class="sec"><div class="row" style="gap:14px"><span class="av" style="width:64px;height:64px;font-size:36px;border-radius:18px">${esc(p.user.avatar)}</span><div><h2 style="font-size:30px">${esc(p.user.displayName)}</h2><span class="small">@${esc(p.user.username)} · Level ${p.stats.level}, ${esc(p.stats.title)}</span></div></div></section>
      <div class="stats"><div><b>${p.stats.completed}</b><span>quests done</span></div><div><b>${p.stats.xp.toLocaleString()}</b><span>total XP</span></div><div><b>🔥 ${p.stats.streak}</b><span>day streak</span></div><div><b>${p.stats.bestStreak}</b><span>best streak</span></div></div>
      <section class="sec"><h2>Achievements</h2><div class="bgs">${p.achievements.map(a => `<div class="bg got"><span class="ic" aria-hidden="true">${a.icon}</span><div><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div></div>`).join('') || '<p class="empty">None yet.</p>'}</div></section>
      <section class="sec"><h2>Recent quests</h2><div class="feed" id="pf">${p.recent.map(e => post({ ...e, user: p.user })).join('') || '<p class="empty">No quests yet.</p>'}</div></section>`);
    wireReacts($('#pf'));
  } catch (e) { main(`<p class="empty">${esc(e.message)}</p>`); }
}

// ---------- me ----------
async function viewMe() {
  const me = state.me, s = me.stats;
  const got = me.achievements.filter(a => a.done).length;
  main(`<div class="stats"><div><b>${s.completed}</b><span>quests done</span></div><div><b>${s.xp.toLocaleString()}</b><span>total XP</span></div><div><b>🔥 ${s.streak}</b><span>day streak</span></div><div><b>${s.bestStreak}</b><span>best streak</span></div></div>
    <section class="sec"><h2>Your year in quests</h2><p class="lead">Each square is a day over the last 20 weeks.</p><div class="heat" id="heat" role="img" aria-label="Days you completed quests"></div></section>
    <section class="sec"><h2>Achievements</h2><p class="lead">${got} of ${me.achievements.length} unlocked.</p><div class="bgs" id="bgs">${[...me.achievements].sort((x, y) => (y.done - x.done) || (y.have / y.goal - x.have / x.goal)).map((a, i) => `<div class="bg ${a.done ? 'got' : ''}" ${i >= Math.max(6, got + 4) ? 'data-more hidden' : ''}><span class="ic" aria-hidden="true">${a.icon}</span><div><b>${esc(a.name)}</b><span>${esc(a.desc)}</span>${a.done ? '' : `<div class="prog" role="img" aria-label="${a.have} of ${a.goal}"><b style="width:${a.have / a.goal * 100}%"></b></div>`}</div></div>`).join('')}</div><button class="ghost bgmore" id="bgmore">Show all ${me.achievements.length}</button></section>
    <section class="sec"><h2>Journal</h2><p class="lead">Everything you've done, with the line you wrote.</p><ul class="jl" id="jl"><li class="empty">Loading…</li></ul><div class="row" style="margin-top:12px"><button class="ghost" id="jmore" hidden>Load more</button></div></section>
    <section class="sec"><h2>My quests</h2><p class="lead">Add your own quests to the deck. They come up when you roll.</p>
      <form id="cqf" class="panel" style="display:grid;gap:10px"><div class="custom"><input class="inp" id="cqt" maxlength="70" placeholder="Quest name, e.g. Try every gelato flavor" aria-label="Quest name" required><input class="inp" id="cqd" maxlength="200" placeholder="What counts as done?" aria-label="What counts as done"></div>
        <div class="row"><select class="inp" id="cqc" aria-label="Category" style="width:auto">${CATS.map(c => `<option>${c}</option>`).join('')}</select><select class="inp" id="cqr" aria-label="Rarity" style="width:auto"><option value="c">Common · 50 XP</option><option value="r">Rare · 100 XP</option><option value="e">Epic · 200 XP</option><option value="l">Legendary · 500 XP</option></select><select class="inp" id="cqm" aria-label="Time" style="width:auto"><option value="30">30 min</option><option value="90" selected>1–2 hrs</option><option value="240">Afternoon</option><option value="1440">All day</option></select><button class="go">Add quest</button></div></form>
      <ul class="ul" id="cql" style="margin-top:12px"></ul></section>
    <section class="sec"><h2>Profile</h2><div class="panel" style="display:grid;gap:12px">
      <div class="field"><label for="pdn">Display name</label><input id="pdn" maxlength="40" value="${esc(me.user.displayName)}"></div>
      <div><span style="font-weight:800;font-size:14px">Avatar</span><div class="avatars" id="avs">${AVATARS.map(a => `<button type="button" data-av="${a}" aria-pressed="${a === me.user.avatar}" aria-label="Avatar ${a}">${a}</button>`).join('')}</div></div>
      <div class="row"><button class="go" id="psave">Save profile</button><button class="ghost" id="logout">Sign out</button></div>
      <details><summary class="small" style="cursor:pointer">Delete my account</summary><div style="display:grid;gap:8px;margin-top:8px"><p class="small" style="margin:0">This deletes your account, quests, journal and photos for good.</p><div class="field"><label for="delpw">Type your password to confirm</label><input id="delpw" type="password" autocomplete="current-password"></div><button class="ghost" id="del" style="border-color:var(--bad);color:var(--bad)">Delete everything</button></div></details>
    </div></section>`);

  $('#bgmore').onclick = () => { $('#bgs').querySelectorAll('[data-more]').forEach(x => x.hidden = false); $('#bgmore').remove(); };
  if (!$('#bgs [data-more]')) $('#bgmore').remove();

  // journal + heatmap
  let before = '';
  const loadJ = async () => {
    const r = await api('GET', '/api/journal' + (before ? '?before=' + before : ''));
    if (!before) {
      const today = new Date(r.today + 'T12:00:00Z');
      const dow = (today.getUTCDay() + 6) % 7;
      const start = new Date(today); start.setUTCDate(start.getUTCDate() - 133 - dow);
      let h = '';
      for (let i = 0; i <= 133 + dow; i++) {
        const d = new Date(start); d.setUTCDate(d.getUTCDate() + i);
        const k = d.toISOString().slice(0, 10), n = r.perDay[k] || 0;
        h += `<i class="${n >= 3 ? 'l3' : n === 2 ? 'l2' : n ? 'l1' : ''}" title="${k}: ${n} quest${n === 1 ? '' : 's'}"></i>`;
      }
      $('#heat').innerHTML = h;
      $('#jl').innerHTML = r.entries.length ? '' : '<li class="empty">Your story starts with your first quest.</li>';
    }
    $('#jl').insertAdjacentHTML('beforeend', r.entries.map(e => `<li class="je" style="--rc:${(RAR[e.rarity] || RAR.c)[1]}"><div><h3>${esc(e.title)}</h3><span class="small">${new Date(e.ts).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${ICON[e.category] || ''} ${esc(e.category)}${e.daily ? ' · daily' : ''}${e.party ? ' · party' : ''}${e.ai ? ' · Quest Master' : ''}</span>${e.note ? `<p class="n">“${esc(e.note)}”</p>` : ''}${e.stars ? `<div class="stars" aria-label="${e.stars} stars">${'★'.repeat(e.stars)}</div>` : ''}</div><div class="x">+${e.xp} XP${e.photo ? `<br><img src="${esc(e.photo)}" alt="" loading="lazy">` : ''}</div></li>`).join(''));
    if (r.entries.length) before = r.entries[r.entries.length - 1].ts;
    $('#jmore').hidden = r.entries.length < 30;
  };
  $('#jmore').onclick = loadJ;

  const drawCustom = async () => {
    const r = await api('GET', '/api/quests/custom');
    $('#cql').innerHTML = r.quests.map(q => `<li><span class="nm"><b>${esc(q.t)}</b><small>${q.d ? esc(q.d) + ' · ' : ''}${q.c} · ${RAR[q.r][0].toLowerCase()} · ${fmtMin(q.m)}</small></span><button class="ghost" data-rmq="${esc(q.id)}">Remove</button></li>`).join('') || '<li class="small">No quests of your own yet.</li>';
  };
  $('#cqf').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/api/quests/custom', { t: $('#cqt').value, d: $('#cqd').value, c: $('#cqc').value, r: $('#cqr').value, m: +$('#cqm').value }); $('#cqt').value = ''; $('#cqd').value = ''; toast('Added to your deck.'); drawCustom(); }
    catch (err) { toast(err.message); }
  };
  $('#cql').onclick = async e => { const id = e.target.dataset.rmq; if (id) { await api('DELETE', '/api/quests/custom/' + encodeURIComponent(id)).catch(() => {}); drawCustom(); } };

  let avatar = me.user.avatar;
  $('#avs').onclick = e => { const b = e.target.closest('[data-av]'); if (!b) return; avatar = b.dataset.av; $('#avs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
  $('#psave').onclick = async () => { try { await api('PATCH', '/api/me', { displayName: $('#pdn').value, avatar }); await refresh(); toast('Profile saved.'); } catch (e) { toast(e.message); } };
  $('#logout').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); state.me = null; history.replaceState({}, '', '/'); render(); };
  $('#del').onclick = async () => {
    try { await api('POST', '/api/me/delete', { password: $('#delpw').value }); state.me = null; history.replaceState({}, '', '/'); render(); toast('Your account is deleted.'); }
    catch (e) { toast(e.message); }
  };
  try { await Promise.all([loadJ(), drawCustom()]); } catch (e) { toast(e.message); }
}

// ---------- start ----------
(async () => {
  try { await loadMe(); } catch { $('#app').innerHTML = '<div class="boot" style="font-size:18px">Can\'t reach the server. Check your connection and reload.</div>'; return; }
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
