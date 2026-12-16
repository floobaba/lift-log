'use strict';
/* Lift log: offline workout logger. All data stays in this browser (localStorage). */

const LB = 0.45359237;
const KEY = 'liftlog.v1';
const DAY_MS = 864e5;

/* ---------------- Program ---------------- */
const EQ_LOOK = { barbell: 'bar', smith: 'bar', dumbbell: 'rack', cable: 'stack', cuff: 'stack', machine: 'stack', bw: 'stack' };
const V = (id, name, eq) => ({ id, name, eq });
const SL = (id, name, vars, o) => Object.assign({ id, name, vars, range: [6, 10], sets: 2, compound: false, optional: false, muscle: 'chest' }, o);
const SLOTS = {
  incline: SL('incline', 'Incline smith bench', [V('incline-reg', 'Regular', 'smith'), V('incline-tnf', 'TNF reverse grip', 'smith')], { compound: true, muscle: 'chest' }),
  shpress: SL('shpress', 'Shoulder press', [V('shpress-machine', 'Machine', 'machine'), V('shpress-db', 'Dumbbell', 'dumbbell')], { compound: true, muscle: 'front delts' }),
  curl: SL('curl', 'Curl', [V('curl-recline', 'Recline', 'dumbbell'), V('curl-cable', 'Standing cable', 'cable')], { muscle: 'biceps' }),
  lateral: SL('lateral', 'Cuffed cable lateral raise', [V('lateral', '', 'cuff')], { range: [12, 15], muscle: 'side delts' }),
  front: SL('front', 'Cuffed cable front raise', [V('front', '', 'cuff')], { range: [12, 15], muscle: 'front delts' }),
  fly: SL('fly', 'Machine chest fly', [V('fly', '', 'machine')], { muscle: 'chest' }),
  hammer: SL('hammer', 'Cable rope hammer curl', [V('hammer', '', 'cable')], { optional: true, muscle: 'biceps' }),
  pulldown: SL('pulldown', 'Wide grip lat pulldown', [V('pulldown', '', 'cable')], { compound: true, muscle: 'back' }),
  csrow: SL('csrow', 'Chest supported row', [V('csrow', '', 'machine')], { compound: true, muscle: 'back' }),
  pushdown: SL('pushdown', 'One-arm tricep pushdown', [V('pushdown', '', 'cable')], { muscle: 'triceps' }),
  lowrow: SL('lowrow', 'Unilateral low row', [V('lowrow', '', 'machine')], { compound: true, muscle: 'back' }),
  triext: SL('triext', 'One-arm tricep extension', [V('triext', '', 'cable')], { muscle: 'triceps' }),
  rear: SL('rear', 'Rear delt fly', [V('rear-pecdec', 'Pec dec', 'machine'), V('rear-cuff', 'Cuffed cable', 'cuff')], { range: [12, 15], optional: true, muscle: 'rear delts' }),
  pullup: SL('pullup', 'Pull-ups', [V('pullup', '', 'bw')], { sets: 1, compound: true, muscle: 'back' }),
  squat: SL('squat', 'Smith squat', [V('squat', '', 'smith')], { compound: true, muscle: 'quads' }),
  legcurl: SL('legcurl', 'Seated leg curl', [V('legcurl', '', 'machine')], { muscle: 'hamstrings' }),
  legpress: SL('legpress', 'Horizontal leg press', [V('legpress', '', 'machine')], { compound: true, muscle: 'quads' }),
  calf: SL('calf', 'Calf raise on leg press', [V('calf', '', 'machine')], { range: [12, 15], muscle: 'calves' }),
  rdl: SL('rdl', 'Smith RDL', [V('rdl', '', 'smith')], { compound: true, optional: true, muscle: 'hamstrings' }),
  crunch: SL('crunch', 'Cable crunch', [V('crunch', '', 'cable')], { range: [12, 15], muscle: 'abs' }),
};
const LEGS = ['squat', 'legcurl', 'legpress', 'calf', 'rdl', 'crunch'];
const DAYS = [
  { id: 'push', name: 'Push', slots: ['incline', 'shpress', 'curl', 'lateral', 'front', 'fly', 'hammer'] },
  { id: 'pull', name: 'Pull', slots: ['pulldown', 'csrow', 'pushdown', 'lowrow', 'triext', 'rear', 'pullup'] },
  { id: 'legs', name: 'Legs', slots: LEGS },
  { id: 'upper', name: 'Upper', slots: ['incline', 'pulldown', 'shpress', 'csrow', 'curl', 'pushdown', 'lateral', 'front', 'triext', 'fly', 'rear', 'pullup', 'hammer'] },
  { id: 'lower', name: 'Lower', slots: LEGS },
];
const MUSCLES = ['chest', 'back', 'front delts', 'side delts', 'rear delts', 'biceps', 'triceps', 'quads', 'hamstrings', 'calves', 'abs'];
const dayById = (id) => DAYS.find((d) => d.id === id);
const varById = (id) => { for (const k in SLOTS) { const v = SLOTS[k].vars.find((x) => x.id === id); if (v) return { slot: SLOTS[k], v }; } return null; };

/* ---------------- Store ---------------- */
function defaults() {
  return { v: 1, settings: { unit: 'lb', smithLb: 20, rest: {}, eq: {}, slotVar: {}, cut: { on: false, start: '' } }, rot: 0, sessions: [], bw: [], active: null };
}
/* Checks saved data and brings older saves up to date. Returns null when it isn't lift log data. */
function normalize(d) {
  if (!d || typeof d !== 'object' || d.v !== 1) return null;
  if (d.sessions != null && !Array.isArray(d.sessions)) return null;
  if (d.bw != null && !Array.isArray(d.bw)) return null;
  const b = defaults(); const st = Object.assign(b.settings, d.settings && typeof d.settings === 'object' ? d.settings : {});
  if (st.smith && typeof st.smith === 'object') { // older saves kept a separate smith weight per unit
    const lb = +st.smith.lb, kg = +st.smith.kg;
    st.smithLb = lb > 0 && lb !== 20 ? lb : kg > 0 && kg !== 9 ? Math.round(kg / LB * 2) / 2 : 20;
  }
  delete st.smith;
  return Object.assign(b, d, { settings: st });
}
let noSave = false; let loadNote = '';
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return defaults(); }
  if (raw == null) return defaults();
  let d = null; try { d = normalize(JSON.parse(raw)); } catch (e) { d = null; }
  if (d) return d;
  // The saved data can't be read. Keep a copy instead of writing over it.
  try { localStorage.setItem(KEY + '.unreadable.' + Date.now(), raw); loadNote = 'Your saved data could not be read. A copy was kept on this phone.'; }
  catch (e) { noSave = true; loadNote = 'Your saved data could not be read, so nothing new will be saved over it.'; }
  return defaults();
}
let S = load();
function save() { if (noSave) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: storage full'); } }

const ui = { route: S.active ? 'workout' : 'home', edit: null, neg: false, anim: null, slide: null, enter: true, progVar: null, prev: null };

/* ---------------- Helpers ---------------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => String(Math.round(n * 100) / 100);
const num = (s) => { const n = parseFloat(s); return isNaN(n) ? null : n; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const unit = () => S.settings.unit;
const dateStr = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const clockStr = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const isBarEq = (eq) => eq === 'barbell' || eq === 'smith';

function smithBase(u) { const lb = Math.max(0, +S.settings.smithLb || 0); return u === 'kg' ? Math.round(lb * LB * 2) / 2 : Math.round(lb * 2) / 2; }
function base(eq, u) { if (eq === 'barbell') return u === 'kg' ? 20 : 45; if (eq === 'smith') return smithBase(u); return 0; }
/* The unit a set is in: a logged set keeps the unit it was logged in. */
const uOf = (s) => s.u || unit();
function stepOf(eq, u) { if (isBarEq(eq) || eq === 'dumbbell') return u === 'kg' ? 2.5 : 5; return u === 'kg' ? 1.25 : 2.5; }
function roundEq(v, eq, u) {
  const st = stepOf(eq, u);
  if (isBarEq(eq)) { const b = base(eq, u); return b + Math.max(0, Math.round((v - b) / st) * st); }
  return Math.max(0, Math.round(v / st) * st);
}
function toU(v, from, to, eq) { if (v == null || isNaN(v)) return null; if (from === to) return v; return roundEq(to === 'kg' ? v * LB : v / LB, eq, to); }
const toKg = (v, u) => (u === 'kg' ? v : v * LB);
const fromKg = (kg, u) => (u === 'kg' ? kg : kg / LB);
const e1rm = (kg, r) => (r <= 1 ? kg : kg * (1 + r / 30));

/* ---------------- History and progress ---------------- */
function varHistory(varId) {
  const out = [];
  for (const s of S.sessions) for (const e of s.entries) if (e.varId === varId && e.sets.length) out.push({ date: s.date, sets: e.sets, eq: e.eq });
  return out;
}
const lastOf = (varId) => { const h = varHistory(varId); return h[h.length - 1] || null; };
const setKey = (st) => ({ kg: toKg(st.w || 0, st.u), r: st.r || 0 });
function better(a, b) { if (!b) return true; if (a.kg > b.kg + 0.05) return true; return Math.abs(a.kg - b.kg) <= 0.05 && a.r > b.r; }
function bestOf(sets) { let b = null; for (const s of sets) { const k = setKey(s); if (better(k, b)) b = k; } return b; }
const bestE1 = (sets) => Math.max(0, ...sets.map((s) => e1rm(toKg(s.w || 0, s.u), s.r || 0)));

function slotStatus(slotId) {
  const seq = []; const bests = {};
  for (const s of S.sessions) {
    const e = s.entries.find((x) => x.slotId === slotId);
    if (!e || !e.sets.length) continue;
    const b = bestOf(e.sets); const prev = bests[e.varId];
    const up = better(b, prev); if (up) bests[e.varId] = b; seq.push(up);
  }
  let streak = 0; for (let i = seq.length - 1; i >= 0 && !seq[i]; i--) streak++;
  return { stalled: streak >= 3, streak };
}
function suggestion(slot, varId, eq) {
  const l = lastOf(varId); if (!l) return null;
  if (l.sets.length < slot.sets || !l.sets.every((s) => !s.a && (s.r || 0) >= slot.range[1])) return null;
  const u = unit();
  const top = Math.max(...l.sets.map((s) => toU(s.w || 0, s.u, u, eq)));
  return roundEq(top + (u === 'kg' ? 2.5 : 5), eq, u);
}
function cutDrops() {
  const c = S.settings.cut; if (!c.on || !c.start) return [];
  const start = new Date(c.start + 'T00:00').getTime(); const from = start - 42 * DAY_MS;
  const out = []; const seen = {};
  for (const k in SLOTS) for (const v of SLOTS[k].vars) {
    if (seen[v.id]) continue; seen[v.id] = 1;
    const h = varHistory(v.id); let baseE = 0; let latest = null;
    for (const x of h) { if (x.date >= from && x.date < start) baseE = Math.max(baseE, bestE1(x.sets)); if (x.date >= start) latest = x; }
    if (!baseE || !latest) continue;
    const cur = bestE1(latest.sets);
    if (cur < baseE * 0.95) out.push({ slot: SLOTS[k], v, pct: Math.round((1 - cur / baseE) * 100) });
  }
  return out;
}
function weekVolume() {
  const since = Date.now() - 7 * DAY_MS; const vol = {}; MUSCLES.forEach((m) => (vol[m] = 0));
  for (const s of S.sessions) if (s.date >= since) for (const e of s.entries) vol[SLOTS[e.slotId].muscle] += e.sets.length;
  if (S.active) for (const k in S.active.entries) vol[SLOTS[k].muscle] += S.active.entries[k].sets.filter((x) => x.done).length;
  return vol;
}

/* ---------------- Active workout ---------------- */
function makeEntry(slot, varId) {
  const v = slot.vars.find((x) => x.id === varId) || slot.vars[0];
  const eq = S.settings.eq[v.id] || v.eq; const u = unit(); const l = lastOf(v.id); const sets = [];
  for (let i = 0; i < slot.sets; i++) {
    const ls = l && (l.sets[i] || l.sets[l.sets.length - 1]);
    const w = ls ? toU(ls.w || 0, ls.u, u, eq) : base(eq, u);
    sets.push({ w: ls || w ? fmt(w) : '', r: '', done: false });
  }
  return { slotId: slot.id, varId: v.id, eq, sets };
}
function entryFor(slotId) {
  let e = S.active.entries[slotId];
  if (!e) {
    const slot = SLOTS[slotId]; const pref = S.settings.slotVar[slotId];
    e = S.active.entries[slotId] = makeEntry(slot, slot.vars.some((v) => v.id === pref) ? pref : slot.vars[0].id);
    save();
  }
  return e;
}
function lastReps(e, i) { const l = lastOf(e.varId); if (!l) return null; const s = l.sets[i] || l.sets[l.sets.length - 1]; return s ? s.r : null; }
const restFor = (slotId) => S.settings.rest[slotId] || (SLOTS[slotId].compound ? 150 : 90);
const doneCount = (a) => Object.values(a.entries).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
const curSlotId = () => dayById(S.active.dayId).slots[S.active.idx];

function startDay(dayId) {
  S.active = { id: uid(), dayId, started: Date.now(), idx: 0, entries: {}, rest: null };
  save(); go('workout');
}
function saveActive() {
  const a = S.active; if (!a) return false;
  const entries = [];
  for (const sid of dayById(a.dayId).slots) {
    const e = a.entries[sid]; if (!e) continue;
    const sets = e.sets.filter((s) => s.done).map((s) => { const o = { w: num(s.w) || 0, u: uOf(s), r: parseInt(s.r, 10) || 0 }; if (s.ar) o.a = 1; return o; });
    if (sets.length) entries.push({ slotId: sid, varId: e.varId, eq: e.eq, sets });
  }
  const di = DAYS.findIndex((d) => d.id === a.dayId);
  S.active = null;
  if (entries.length) { S.sessions.push({ id: a.id, dayId: a.dayId, date: Date.now(), entries }); S.rot = (di + 1) % DAYS.length; }
  save(); return entries.length > 0;
}

/* ---------------- Rest timer and sound ---------------- */
let actx = null; let primed = false;
/* iPhones only let a page make sound after a real tap (touchend or click), so the sound is switched on then and kept awake. */
function unlockAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state !== 'running') actx.resume();
    if (!primed) { // a silent blip during the tap is what unlocks sound on iOS
      const b = actx.createBuffer(1, 1, 22050); const src = actx.createBufferSource(); src.buffer = b; src.connect(actx.destination); src.start(0); primed = true;
    }
  } catch (e) { actx = null; }
}
function tones() {
  const t = actx.currentTime + 0.05;
  [0, 0.25, 0.5, 1.1, 1.35, 1.6].forEach((d) => {
    const o = actx.createOscillator(); const g = actx.createGain(); o.type = 'square'; o.frequency.value = 1046;
    g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.5, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.2);
    o.connect(g); g.connect(actx.destination); o.start(t + d); o.stop(t + d + 0.22);
  });
}
function beep() {
  try { if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]); } catch (e) { /* not on iPhone */ }
  if (!actx) return;
  try { if (actx.state === 'running') tones(); else actx.resume().then(tones).catch(() => {}); } catch (e) { /* no sound */ }
}
function startRest(slotId) { const t = restFor(slotId); S.active.rest = { slotId, end: Date.now() + t * 1000, total: t, alerted: false }; }
function restRemaining() { const r = S.active && S.active.rest; if (!r) return null; return Math.max(0, Math.ceil((r.end - Date.now()) / 1000)); }
function tick() {
  if (!S.active || !S.active.rest) return;
  const rem = restRemaining(); const r = S.active.rest;
  const clock = document.getElementById('restClock'); const ring = document.getElementById('restRing'); const lab = document.getElementById('restLabel');
  if (clock) clock.textContent = clockStr(rem);
  if (ring) ring.setAttribute('stroke-dashoffset', String(194.8 * (1 - rem / r.total)));
  if (lab) lab.textContent = rem > 0 ? 'Rest' : 'Rest done, go';
  if (rem === 0 && !r.alerted) { r.alerted = true; save(); beep(); }
}
setInterval(tick, 250);

/* ---------------- Toast ---------------- */
let toastT = null;
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg; requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------------- SVG pieces (from the approved mockups) ---------------- */
const PL = { lb: [55, 45, 35, 25, 15, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] };
const DIA = { lb: { 55: 64, 45: 64, 35: 57, 25: 47, 15: 40, 10: 34, 5: 26, 2.5: 20 }, kg: { 25: 64, 20: 64, 15: 57, 10: 47, 5: 34, 2.5: 26, 1.25: 20 } };
const TH = { lb: { 55: 7, 45: 6, 35: 5.5, 25: 5, 15: 4.5, 10: 4, 5: 3.5, 2.5: 3 }, kg: { 25: 7, 20: 6, 15: 5.5, 10: 5, 5: 4, 2.5: 3.5, 1.25: 3 } };
function plateCol(n, u) {
  if (u === 'kg' && n === 10) return '#2FA45A';
  if (n === 1.25 || n === 2.5 || n === 5 || n === 10) return '#16171B';
  const k = u === 'kg' ? n : n * LB;
  return k >= 24 ? '#D63A3A' : k >= 19 ? '#2F6FE0' : k >= 14 ? '#E8C02E' : k >= 9 ? '#2FA45A' : '#E9EAEE';
}
/* Plates on one side of the bar: the plates he actually loaded (s.pl) when they still add up to the weight, else a best guess. */
function greedyPlates(side, u) { const pl = []; for (const n of PL[u]) while (side >= n - 0.001) { pl.push(n); side -= n; } return pl; }
function sidePlates(s, eq, u) {
  const w = num(s.w); const side = w == null ? 0 : Math.max(0, (w - base(eq, u)) / 2);
  if (Array.isArray(s.pl) && s.pl.length && Math.abs(s.pl.reduce((a, b) => a + b, 0) - side) < 0.01) return s.pl.slice();
  return greedyPlates(side, u);
}
function barSvg(id, s, eq, u, done, go) {
  const pl = sidePlates(s, eq, u).slice(0, 6);
  let xl = 82, xr = 258, plates = '';
  if (done) pl.forEach((n, k) => {
    const t = TH[u][n], h = DIA[u][n], y = 35 - h / 2, col = plateCol(n, u), sw = Math.max(1.2, t * 0.32), dl = 'animation-delay:' + (k * 0.07) + 's';
    xl -= t + 1;
    plates += `<g class="plL${go ? ' go' : ''}" style="${dl}"><rect x="${xl}" y="${y}" width="${t}" height="${h}" rx="1.5" fill="url(#bm${id})"/><rect x="${xl + (t - sw) / 2}" y="${y}" width="${sw}" height="${h}" rx="0.6" fill="${col}"/></g>`;
    plates += `<g class="plR${go ? ' go' : ''}" style="${dl}"><rect x="${xr + 1}" y="${y}" width="${t}" height="${h}" rx="1.5" fill="url(#bm${id})"/><rect x="${xr + 1 + (t - sw) / 2}" y="${y}" width="${sw}" height="${h}" rx="0.6" fill="${col}"/></g>`;
    xr += t + 1;
  });
  return `<svg aria-hidden="true" width="100%" height="70" viewBox="0 0 340 70" preserveAspectRatio="xMidYMid meet" style="overflow:visible">
<rect x="18" y="33" width="304" height="4" rx="2" fill="#A4A9B1"/><rect x="6" y="31" width="78" height="8" rx="2" fill="#C9CDD3"/><rect x="256" y="31" width="78" height="8" rx="2" fill="#C9CDD3"/>
<rect x="82" y="27" width="5" height="16" rx="1.5" fill="#8C9199"/><rect x="253" y="27" width="5" height="16" rx="1.5" fill="#8C9199"/>
<defs><linearGradient id="bm${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2F4F6"/><stop offset="0.35" stop-color="#B9BEC6"/><stop offset="0.55" stop-color="#8A8F98"/><stop offset="0.8" stop-color="#C9CDD3"/><stop offset="1" stop-color="#9DA2AA"/></linearGradient></defs>${plates}</svg>`;
}
function dbHead(lbN) { const hw = Math.max(4, 19.25 * lbN / 100); const hh = lbN >= 39.5 ? 22 : lbN >= 24.5 ? 18 : 14; return { hw, hh }; }
function rackSvg(id, w, u, done, go) {
  const lbN = w == null ? 50 : (u === 'kg' ? w / LB : w);
  const { hw, hh } = dbHead(lbN); const sc = 1.55;
  const one = (cx) => `<g transform="translate(${cx - 35 * sc} ${50 - (15 + hh / 2) * sc}) scale(${sc})"><rect x="25" y="13.2" width="20" height="3.6" rx="1.6" fill="url(#dg${id})"/><rect x="${23.5 - hw}" y="${15 - hh / 2}" width="${hw}" height="${hh}" rx="1.8" fill="url(#dh${id})"/><rect x="46.5" y="${15 - hh / 2}" width="${hw}" height="${hh}" rx="1.8" fill="url(#dh${id})"/><rect x="23.5" y="11" width="1.8" height="8" rx="0.6" fill="#8C9199"/><rect x="44.7" y="11" width="1.8" height="8" rx="0.6" fill="#8C9199"/></g>`;
  const gs = done ? (go ? 'class="dbg go"' : 'class="dbg"') : 'class="dbg" style="transform:translateY(-16px);opacity:.4"';
  return `<svg aria-hidden="true" width="100%" height="70" viewBox="0 0 340 70" preserveAspectRatio="xMidYMid meet" style="overflow:visible">
<defs><linearGradient id="dh${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A4D54"/><stop offset="0.45" stop-color="#26282D"/><stop offset="1" stop-color="#141518"/></linearGradient><linearGradient id="dg${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9ECF0"/><stop offset="0.5" stop-color="#9DA2AA"/><stop offset="1" stop-color="#6E737B"/></linearGradient></defs>
<rect x="20" y="50" width="300" height="7" rx="2" fill="#2E3035"/><rect x="20" y="57" width="300" height="5" rx="1.5" fill="#141518"/>
<path d="M60 50 Q95 60 130 50" fill="none" stroke="#45484F" stroke-width="3"/><path d="M210 50 Q245 60 280 50" fill="none" stroke="#45484F" stroke-width="3"/>
<g ${gs}>${one(95)}${one(245)}</g></svg>`;
}
const STACK_DECOR = `<div aria-hidden="true" style="position:absolute;left:50%;top:0;width:34px;height:34px;margin-left:-17px;border-radius:50%;background:radial-gradient(circle,#0B0C0E 0 4px,#9DA2AA 4.5px 6px,#26282C 6.5px 13px,#3A3D43 13.5px 15px,#1A1B1E 15.5px);box-shadow:0 2px 6px rgba(0,0,0,0.6)"></div>
<div aria-hidden="true" style="position:absolute;left:50%;top:17px;height:36px;width:3px;margin-left:-1.5px;background:linear-gradient(90deg,#111,#55585F,#111)"></div>
<div aria-hidden="true" style="position:absolute;left:50%;top:50px;width:10px;height:10px;margin-left:-5px;border-radius:50%;border:2px solid #A4A9B1"></div>
<div aria-hidden="true" class="chrome" style="position:absolute;left:50%;top:58px;width:8px;height:10px;margin-left:-4px;border-radius:2px"></div>
<div aria-hidden="true" class="chrome" style="position:absolute;left:26px;top:30px;bottom:0;width:7px;border-radius:3px"></div>
<div aria-hidden="true" class="chrome" style="position:absolute;right:26px;top:30px;bottom:0;width:7px;border-radius:3px"></div>
<div aria-hidden="true" style="position:absolute;left:0;right:0;top:66px;height:18px;border-radius:3px;background:linear-gradient(180deg,#2C2E33,#18191C);border:1px solid #000;box-shadow:inset 0 1px 0 rgba(255,255,255,0.12)"></div>
<div aria-hidden="true" class="chrome" style="position:absolute;left:18px;top:70px;width:22px;height:10px;border-radius:2px"></div>
<div aria-hidden="true" class="chrome" style="position:absolute;right:18px;top:70px;width:22px;height:10px;border-radius:2px"></div>
<div aria-hidden="true" style="position:absolute;left:18px;bottom:0;width:22px;height:10px;border-radius:3px;background:#0A0A0B"></div>
<div aria-hidden="true" style="position:absolute;right:18px;bottom:0;width:22px;height:10px;border-radius:3px;background:#0A0A0B"></div>`;
const EQ_ICONS = {
  barbell: ['Barbell', '<svg aria-hidden="true" width="62" height="32" viewBox="0 0 64 32"><rect x="3" y="15" width="58" height="2" rx="1" fill="currentColor" opacity="0.55"/><rect x="25" y="14.5" width="14" height="3" rx="1" fill="currentColor" opacity="0.3"/><rect x="1" y="14" width="3" height="4" rx="1" fill="currentColor" opacity="0.7"/><rect x="60" y="14" width="3" height="4" rx="1" fill="currentColor" opacity="0.7"/><rect x="5" y="10.5" width="2.6" height="11" rx="1" fill="currentColor" opacity="0.8"/><rect x="56.4" y="10.5" width="2.6" height="11" rx="1" fill="currentColor" opacity="0.8"/><rect x="8" y="7" width="3.8" height="18" rx="1.3" fill="currentColor"/><rect x="52.2" y="7" width="3.8" height="18" rx="1.3" fill="currentColor"/><rect x="12.4" y="13" width="1.5" height="6" rx="0.6" fill="currentColor" opacity="0.6"/><rect x="50.1" y="13" width="1.5" height="6" rx="0.6" fill="currentColor" opacity="0.6"/></svg>'],
  dumbbell: ['Dumbbell', '<svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32"><rect x="17" y="14.5" width="14" height="3" rx="1.5" fill="currentColor" opacity="0.6"/><rect x="6" y="7" width="8" height="18" rx="2" fill="currentColor"/><rect x="34" y="7" width="8" height="18" rx="2" fill="currentColor"/><rect x="14" y="10" width="3" height="12" rx="1" fill="currentColor" opacity="0.8"/><rect x="31" y="10" width="3" height="12" rx="1" fill="currentColor" opacity="0.8"/></svg>'],
  smith: ['Smith', '<svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32"><rect x="10" y="29" width="28" height="2.5" rx="1" fill="currentColor" opacity="0.6"/><rect x="10" y="1" width="28" height="2" rx="1" fill="currentColor" opacity="0.45"/><rect x="12" y="2" width="2.5" height="28" rx="1" fill="currentColor" opacity="0.85"/><rect x="33.5" y="2" width="2.5" height="28" rx="1" fill="currentColor" opacity="0.85"/><rect x="1" y="12" width="46" height="2" rx="1" fill="currentColor"/><rect x="10.5" y="10" width="5.5" height="6" rx="1.2" fill="currentColor" opacity="0.9"/><rect x="32" y="10" width="5.5" height="6" rx="1.2" fill="currentColor" opacity="0.9"/><rect x="5" y="7" width="3.5" height="12" rx="1.2" fill="currentColor"/><rect x="39.5" y="7" width="3.5" height="12" rx="1.2" fill="currentColor"/><rect x="11" y="22" width="4.5" height="1.6" rx="0.8" fill="currentColor" opacity="0.6"/><rect x="32.5" y="22" width="4.5" height="1.6" rx="0.8" fill="currentColor" opacity="0.6"/></svg>'],
  cuff: ['Cable cuff', '<svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32"><rect x="20" y="0.5" width="8" height="3" rx="1" fill="currentColor" opacity="0.5"/><circle cx="24" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="7" r="1.2" fill="currentColor"/><path d="M24 11 V17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="24" cy="18.2" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M24 19.8 V21" stroke="currentColor" stroke-width="1.4"/><rect x="15" y="21" width="18" height="10" rx="5" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="19" y="24.2" width="10" height="3.6" rx="1.8" fill="currentColor" opacity="0.45"/></svg>'],
  cable: ['Cable', '<svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32"><rect x="20" y="0.5" width="8" height="3" rx="1" fill="currentColor" opacity="0.5"/><circle cx="24" cy="7" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="7" r="1.2" fill="currentColor"/><path d="M24 11 V17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="24" cy="18.2" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M24 19.8 L15 23 Q14 30 18 30 H30 Q34 30 33 23 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><rect x="17" y="26" width="14" height="4" rx="2" fill="currentColor" opacity="0.85"/></svg>'],
  machine: ['Machine', '<svg aria-hidden="true" width="48" height="32" viewBox="0 0 48 32"><rect x="10" y="1" width="28" height="2" rx="1" fill="currentColor" opacity="0.5"/><rect x="10" y="29" width="28" height="2.5" rx="1" fill="currentColor" opacity="0.6"/><rect x="15" y="2" width="1.4" height="27" fill="currentColor" opacity="0.45"/><rect x="31.6" y="2" width="1.4" height="27" fill="currentColor" opacity="0.45"/><path d="M24 2 V10" stroke="currentColor" stroke-width="1.4"/><rect x="13" y="10" width="22" height="3" rx="1" fill="currentColor"/><rect x="13" y="14" width="22" height="3" rx="1" fill="currentColor" opacity="0.85"/><rect x="13" y="18" width="22" height="3" rx="1" fill="currentColor" opacity="0.85"/><rect x="13" y="22" width="22" height="3" rx="1" fill="currentColor" opacity="0.85"/><rect x="13" y="26" width="22" height="2.5" rx="1" fill="currentColor" opacity="0.85"/><rect x="35" y="18.6" width="6" height="1.8" rx="0.9" fill="currentColor"/><circle cx="42" cy="19.5" r="1.8" fill="currentColor"/></svg>'],
};
function plateIcon(n, d, col, i) {
  return `<svg aria-hidden="true" width="${d}" height="${d}" viewBox="0 0 200 200"><defs><linearGradient id="cr${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6F7F9"/><stop offset="0.3" stop-color="#C9CDD3"/><stop offset="0.5" stop-color="#8C9199"/><stop offset="0.7" stop-color="#D3D6DB"/><stop offset="1" stop-color="#9DA2AA"/></linearGradient><linearGradient id="cf${i}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4E7EB"/><stop offset="0.45" stop-color="#A8ADB5"/><stop offset="0.6" stop-color="#C6CAD0"/><stop offset="1" stop-color="#8E939B"/></linearGradient></defs><circle cx="100" cy="100" r="100" fill="url(#cr${i})"/><circle cx="100" cy="100" r="86" fill="url(#cf${i})"/><circle cx="100" cy="100" r="78" fill="none" stroke="${col}" stroke-width="9"/><circle cx="100" cy="100" r="44" fill="url(#cr${i})"/><circle cx="100" cy="100" r="34" fill="url(#cf${i})"/><circle cx="100" cy="100" r="18" fill="#0E0F12"/></svg>`;
}
function stackIcon(blocks) {
  let rects = ''; let top = 34;
  for (let k = 0; k < 5; k++) {
    const part = Math.max(0, Math.min(1, blocks - k)); const h = part >= 1 ? 5.2 : part > 0 ? 2.6 : 0;
    if (!h) continue; const y = 34 - (k + 1) * 6.6 + (5.2 - h); top = y;
    rects += `<rect x="4" y="${y}" width="32" height="${h}" rx="1.6" fill="#3A3D46" stroke="rgba(255,255,255,0.32)" stroke-width="0.8"/>`;
  }
  return `<svg aria-hidden="true" width="40" height="36" viewBox="0 0 40 36"><rect x="9" y="0" width="1.2" height="36" fill="rgba(255,255,255,0.25)"/><rect x="29.8" y="0" width="1.2" height="36" fill="rgba(255,255,255,0.25)"/>${rects}<rect x="36" y="${top + 1}" width="3.5" height="2" rx="1" fill="#FF8A33"/></svg>`;
}
function dbIcon(lbN) {
  const { hw, hh } = dbHead(lbN);
  return `<svg aria-hidden="true" width="58" height="25" viewBox="0 0 70 30"><rect x="25" y="13.5" width="20" height="3" rx="1.5" fill="#B9BDC6"/><rect x="${23.5 - hw}" y="${15 - hh / 2}" width="${hw}" height="${hh}" rx="1.6" fill="#2A2C33" stroke="rgba(255,255,255,0.3)" stroke-width="0.8"/><rect x="46.5" y="${15 - hh / 2}" width="${hw}" height="${hh}" rx="1.6" fill="#2A2C33" stroke="rgba(255,255,255,0.3)" stroke-width="0.8"/><rect x="23.5" y="11" width="1.8" height="8" rx="0.6" fill="#6B6F78"/><rect x="44.7" y="11" width="1.8" height="8" rx="0.6" fill="#6B6F78"/></svg>`;
}
const CHEV_L = '<svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 L2 8 L8 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEV_R = '<svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 2 L8 8 L2 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/* ---------------- Segmented control ---------------- */
function seg(key, opts, idx, big, act) {
  const n = opts.length; const pad = big ? 4 : 3;
  const to = `translateX(${idx * 100}%)`;
  return `<div class="gl seg${big ? ' big' : ''}" style="${big ? 'width:100%;max-width:320px' : 'width:96px'}"><div aria-hidden="true" class="gl2 thumb" data-slide="${key}" data-to="${to}" style="width:calc((100% - ${pad * 2}px) / ${n});transform:${to}"></div>${opts.map((o, i) => `<button class="press" data-act="${act}" data-i="${i}" style="color:${i === idx ? '#07080C' : 'rgba(245,246,250,0.85)'}">${esc(o)}</button>`).join('')}</div>`;
}

/* ---------------- Pages ---------------- */
function homePage() {
  const next = DAYS[S.rot]; const a = S.active;
  const flags = flagList();
  const lastBw = S.bw[S.bw.length - 1];
  const bwTxt = lastBw ? fmt(Math.round(fromKg(toKg(lastBw.w, lastBw.u), unit()) * 10) / 10) + ' ' + unit() : 'Not logged yet';
  const resume = a ? `<div class="gl card rise"><div class="tiny">In progress</div><div class="between" style="margin-top:6px"><div><h1>${esc(dayById(a.dayId).name)}</h1><div class="muted small">${doneCount(a)} sets logged</div></div><button class="pill light press" data-act="resume">Resume</button></div></div>` : '';
  const nextCard = a ? '' : `<div class="gl card rise"><div class="tiny">Next up · Day ${S.rot + 1} of 5</div><div class="between" style="margin-top:6px;align-items:flex-end"><h1 style="font-size:44px">${esc(next.name)}</h1><button class="pill light press" data-act="start" data-day="${next.id}">Start</button></div><div class="muted small" style="margin-top:8px;line-height:1.4">${next.slots.map((s) => esc(SLOTS[s].name)).join(' · ')}</div></div>`;
  return `<div class="page">
<div class="between"><div class="osw" style="font-size:22px;font-weight:600;letter-spacing:0.04em">LIFT LOG</div><div class="row"><button class="pill press" data-act="go" data-to="progress">Progress</button><button class="iconbtn press" data-act="go" data-to="settings" aria-label="Settings"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.2 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.7c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 13 8.5a3.5 3.5 0 0 1 0 7z"/></svg></button></div></div>
${resume}${nextCard}
<div class="rise2"><div class="tiny" style="margin:4px 0 8px">${a ? 'Days' : 'Or pick a day'}</div><div class="daygrid">${DAYS.map((d, i) => `<button class="daybtn press${i === S.rot ? ' next' : ''}" data-act="start" data-day="${d.id}">${esc(d.name)}</button>`).join('')}</div></div>
<div class="gl card rise2 between"><div><div class="tiny">Bodyweight</div><div class="osw" style="font-size:26px;font-weight:600;margin-top:2px">${esc(bwTxt)}</div>${lastBw ? `<div class="dim small">${dateStr(lastBw.date)}</div>` : ''}</div><button class="pill press" data-act="bw">Log</button></div>
${flags.length ? `<div class="gl card rise3" style="display:flex;flex-direction:column;gap:10px"><div class="tiny">Heads up</div>${flags.join('')}</div>` : ''}
</div>`;
}
function flagList() {
  const out = [];
  const seen = new Set();
  for (const d of DAYS) for (const sid of d.slots) {
    if (seen.has(sid)) continue; seen.add(sid);
    const st = slotStatus(sid);
    if (st.stalled) out.push(`<div class="flag"><span class="dot"></span><span>${esc(SLOTS[sid].name)}: no new best in ${st.streak} sessions.</span></div>`);
  }
  for (const c of cutDrops()) out.push(`<div class="flag"><span class="dot red"></span><span>${esc(c.slot.name)}${c.v.name ? ' (' + esc(c.v.name) + ')' : ''}: est. 1RM down ${c.pct}% since the cut started.</span></div>`);
  if (volumeReady()) {
    const vol = weekVolume(); const low = MUSCLES.filter((m) => vol[m] < 10);
    if (low.length) out.push(`<div class="flag"><span class="dot"></span><span>Under 10 sets in the last 7 days: ${low.map((m) => esc(m) + ' (' + vol[m] + ')').join(', ')}.</span></div>`);
  }
  return out;
}
const volumeReady = () => S.sessions.length > 0 && Date.now() - S.sessions[0].date >= 6 * DAY_MS;

function setRow(e, i, look, slot) {
  const s = e.sets[i]; const u = uOf(s); const w = num(s.w);
  const go = ui.anim && ui.anim.slotId === e.slotId && ui.anim.i === i;
  const ed = ui.edit && ui.edit.slotId === e.slotId && ui.edit.i === i ? ui.edit.kind : '';
  const lr = lastReps(e, i);
  const reps = s.r !== '' ? esc(s.r) : `<span class="ph">${lr != null ? esc(lr) : '–'}</span>`;
  const wBtn = (big) => `<button class="field${ed === 'w' ? ' on' : ''}" data-act="editW" data-i="${i}" aria-label="Edit weight" style="font-size:${big}px">${s.w !== '' ? esc(s.w) : '–'}</button>`;
  const rBtn = (big) => `<button class="field r${ed === 'r' ? ' on' : ''}" data-act="editR" data-i="${i}" aria-label="Edit reps" style="font-size:${big}px">${reps}</button>`;
  const numFg = s.done ? '#F5F6FA' : 'rgba(245,246,250,0.45)';
  const id = e.slotId + i;
  if (look === 'stack') {
    const label = e.eq === 'bw' ? 'Added ' + u : u;
    return `<div class="stackrow" style="background:${s.done ? 'linear-gradient(180deg,#2B2D32,#1E1F23)' : 'linear-gradient(180deg,#1F2024,#16171A)'}">
<span aria-hidden="true" class="setnum" style="left:30px;top:3px;color:${numFg}">SET ${i + 1}</span>
<div style="padding-top:6px">${wBtn(26)}<div class="tiny">${label}</div></div>
<button class="pinbtn" data-act="toggle" data-i="${i}" aria-label="${s.done ? 'Pull pin, mark set not done' : 'Insert pin, mark set done'}"><span aria-hidden="true" class="pinhole"></span>${s.done ? `<span aria-hidden="true" class="pin${go ? ' go' : ''}"></span>` : ''}<span aria-hidden="true" class="hint" style="top:auto;bottom:2px;opacity:${s.done ? 0 : 1}">PIN</span></button>
<div style="padding-top:6px;text-align:right">${rBtn(26)}<div class="tiny">Reps</div></div></div>`;
  }
  const bar = look === 'bar';
  const svg = bar ? barSvg(id, s, e.eq, u, s.done, go) : rackSvg(id, w, u, s.done, go);
  return `<div class="setbox" style="border:1px solid ${s.done ? 'rgba(255,255,255,0.35)' : '#3E4148'};background:${bar ? 'linear-gradient(180deg,#2C2E33,#222428)' : 'linear-gradient(180deg,#1C1D21,#151619)'};box-shadow:inset 0 1px 0 rgba(255,255,255,${bar ? 0.1 : 0.06})">
<span aria-hidden="true" class="setnum" style="color:${numFg}">SET ${i + 1}</span>
<button class="tapzone" data-act="toggle" data-i="${i}" aria-label="${bar ? (s.done ? 'Unload bar, mark set not done' : 'Load bar, mark set done') : (s.done ? 'Lift dumbbells, mark set not done' : 'Rack dumbbells, mark set done')}">${svg}<span aria-hidden="true" class="hint" style="opacity:${s.done ? 0 : 1}">${bar ? 'TAP TO LOAD' : 'TAP TO RACK'}</span></button>
<div class="between" style="align-items:flex-end"><div>${wBtn(24)}<div class="tiny">${u}${bar ? '' : ' each'}</div></div><div style="text-align:right">${rBtn(24)}<div class="tiny">Reps</div></div></div></div>`;
}

function workoutPage() {
  const a = S.active; const day = dayById(a.dayId); const di = DAYS.indexOf(day);
  const sid = curSlotId(); const slot = SLOTS[sid]; const e = entryFor(sid); const u = unit();
  const look = EQ_LOOK[e.eq]; const vi = slot.vars.findIndex((v) => v.id === e.varId);
  const l = lastOf(e.varId);
  const lastTxt = l ? 'Last time: ' + l.sets.map((s) => fmt(toU(s.w || 0, s.u, u, e.eq)) + ' × ' + s.r).join(', ') : 'First time logging this';
  const sug = suggestion(slot, e.varId, e.eq);
  const st = slotStatus(sid);
  const drop = cutDrops().find((c) => c.v.id === e.varId);
  const anyDone = e.sets.some((s) => s.done);
  const enter = ui.enter;
  const rem = restRemaining(); const r = a.rest; const running = r && rem != null;
  const total = running ? r.total : restFor(sid);
  const shown = running ? rem : restFor(sid);
  const dash = running ? 194.8 * (1 - rem / r.total) : 0;
  const next = day.slots[a.idx + 1];
  const box = look !== 'stack';
  return `<div class="page">
<div class="between">
<div class="row" style="gap:10px;min-width:0"><button class="iconbtn press" data-act="go" data-to="home" aria-label="Home">${CHEV_L}</button><div class="small muted" style="letter-spacing:0.04em;white-space:nowrap">${esc(day.name)} · Day ${di + 1} of 5</div></div>
<div class="row">${seg('unit', ['lb', 'kg'], u === 'kg' ? 1 : 0, false, 'unit')}<button class="pill press" data-act="finish">Finish</button></div>
</div>
<div class="${enter ? 'rise' : ''}" style="display:flex;flex-direction:column;gap:10px">
<div><h1>${esc(slot.name)}</h1>${slot.optional ? '<div class="tiny" style="margin-top:4px">Optional</div>' : ''}</div>
${slot.vars.length > 1 ? seg('var', slot.vars.map((v) => v.name), vi, true, 'variant') : ''}
<div class="small muted" style="font-size:14px">${esc(lastTxt)} · ${slot.sets === 1 ? '1 set · ' : ''}${slot.range[0]}–${slot.range[1]} reps</div>
${sug != null ? `<div class="between gl" style="border-radius:16px;padding:10px 12px"><span style="font-size:14px">You hit ${slot.range[1]}+ on every set last time. Try <b>${fmt(sug)} ${u}</b>.</span><button class="pill ghost press" style="min-height:34px;padding:0 12px" data-act="useSug" data-w="${fmt(sug)}">Use</button></div>` : ''}
${st.stalled ? `<div class="flag"><span class="dot"></span><span class="small">No new best in ${st.streak} sessions on this lift.</span></div>` : ''}
${drop ? `<div class="flag"><span class="dot red"></span><span class="small">Est. 1RM is down ${drop.pct}% since the cut started.</span></div>` : ''}
</div>
<div class="${box ? 'gl ' : ''}${enter ? 'rise2' : ''}" style="position:relative;border-radius:20px;padding:${box ? '8px' : '84px 0 10px'};display:flex;flex-direction:column;gap:${box ? '4px' : '0px'}">
${box ? '' : STACK_DECOR}${e.sets.map((_, i) => setRow(e, i, look, slot)).join('')}<div aria-hidden="true" style="height:${box ? 0 : 6}px"></div></div>
<div class="gl ${enter ? 'rise3' : ''}" style="border-radius:20px;padding:16px 18px;display:flex;align-items:center;gap:16px">
<svg aria-hidden="true" width="72" height="72" viewBox="0 0 72 72" style="flex:none"><circle cx="36" cy="36" r="31" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="6"/><circle id="restRing" cx="36" cy="36" r="31" fill="none" stroke="#FF8A33" stroke-width="6" stroke-linecap="round" stroke-dasharray="194.8" stroke-dashoffset="${running ? dash : 194.8}" transform="rotate(-90 36 36)" style="transition:stroke-dashoffset .25s linear"/></svg>
<div style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0"><span id="restLabel" class="small muted">${running ? (rem > 0 ? 'Rest' : 'Rest done, go') : 'Rest for this lift'}</span><span id="restClock" class="osw" style="font-size:40px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.1">${clockStr(shown)}</span>${running ? '' : `<span class="dim" style="font-size:11px">Starts when you finish a set</span>`}</div>
<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"><div class="row" style="gap:6px"><button class="iconbtn press" data-hold="rest" data-d="-15" aria-label="15 seconds less" style="font-size:13px;font-weight:700">−15</button><button class="iconbtn press" data-hold="rest" data-d="15" aria-label="15 seconds more" style="font-size:13px;font-weight:700">+15</button></div>${running && rem > 0 ? '<button class="pill ghost press" data-act="skipRest" style="min-height:32px;padding:0 12px;font-size:13px">Skip</button>' : ''}</div>
</div>
<div class="gl" style="flex-shrink:0;margin-top:auto;border-radius:28px;padding:6px;display:flex;align-items:center;gap:6px">
<button class="iconbtn press" data-act="prevEx" aria-label="Previous exercise" style="border:none;background:transparent;opacity:${a.idx > 0 ? 1 : 0.3}" ${a.idx > 0 ? '' : 'disabled'}>${CHEV_L}</button>
<button class="press" data-act="list" style="flex:1;min-width:0;min-height:44px;border:none;background:transparent;text-align:left;padding:0 4px;display:flex;justify-content:space-between;align-items:center;gap:8px"><span style="font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${next ? 'Next: ' + esc(SLOTS[next].name) : 'Last exercise'}</span><span class="small muted" style="white-space:nowrap">${a.idx + 1} of ${day.slots.length}</span></button>
<button class="iconbtn press" data-act="${next ? 'nextEx' : 'finish'}" aria-label="${next ? 'Next exercise' : 'Finish workout'}" style="${anyDone && !next ? 'background:#F1F2F4;color:#07080C;border-color:#F1F2F4' : 'border:none;background:transparent'}">${CHEV_R}</button>
</div>
</div>`;
}

function lineChart(series, u) {
  const pts = series.flatMap((s) => s.pts); if (pts.length < 1) return '<div class="dim small">Log a session to see this chart.</div>';
  const W = 340, H = 160, L = 38, R = 10, T = 12, B = 22;
  let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  let y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  if (x1 === x0) { x0 -= DAY_MS; x1 += DAY_MS; }
  if (y1 - y0 < 1) { y0 -= 5; y1 += 5; } else { const p = (y1 - y0) * 0.12; y0 -= p; y1 += p; }
  const X = (x) => L + (x - x0) / (x1 - x0) * (W - L - R); const Y = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  let g = `<line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#2A2C30"/><line x1="${L}" y1="${T}" x2="${W - R}" y2="${T}" stroke="#1E2023"/>`;
  g += `<text x="${L - 6}" y="${T + 4}" text-anchor="end" font-size="10" fill="rgba(245,246,250,0.5)">${fmt(Math.round(y1))}</text><text x="${L - 6}" y="${H - B}" text-anchor="end" font-size="10" fill="rgba(245,246,250,0.5)">${fmt(Math.round(y0))}</text>`;
  g += `<text x="${L}" y="${H - 6}" font-size="10" fill="rgba(245,246,250,0.5)">${dateStr(x0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="10" fill="rgba(245,246,250,0.5)">${dateStr(x1)}</text>`;
  for (const s of series) {
    if (!s.pts.length) continue;
    const d = s.pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
    g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="5 5"' : ''}/>`;
    g += s.pts.map((p) => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3" fill="${s.color}"/>`).join('');
  }
  return `<svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block">${g}</svg>`;
}
function progressPage() {
  const u = unit();
  const vars = []; const seen = {};
  for (const d of DAYS) for (const sid of d.slots) for (const v of SLOTS[sid].vars) { if (seen[v.id]) continue; seen[v.id] = 1; if (varHistory(v.id).length) vars.push({ slot: SLOTS[sid], v }); }
  if (!ui.progVar || !vars.some((x) => x.v.id === ui.progVar)) ui.progVar = vars[0] ? vars[0].v.id : null;
  let liftHtml = '<div class="dim small">Finish a workout and your lifts show up here.</div>';
  if (ui.progVar) {
    const h = varHistory(ui.progVar); const { slot, v } = varById(ui.progVar);
    const e1 = h.map((x) => ({ x: x.date, y: Math.round(fromKg(bestE1(x.sets), u) * 10) / 10 }));
    const bs = h.map((x) => { const b = bestOf(x.sets); return { x: x.date, y: Math.round(fromKg(b.kg, u) * 10) / 10, r: b.r }; });
    let best = null; for (const x of h) { const b = bestOf(x.sets); if (better(b, best)) best = b; }
    const topE = Math.max(...e1.map((p) => p.y));
    liftHtml = `<select data-change="progVar" aria-label="Lift">${vars.map((x) => `<option value="${x.v.id}"${x.v.id === ui.progVar ? ' selected' : ''}>${esc(x.slot.name)}${x.v.name ? ' · ' + esc(x.v.name) : ''}</option>`).join('')}</select>
<div class="row" style="gap:18px;margin:12px 0 6px"><div><div class="tiny">Best est. 1RM</div><div class="osw" style="font-size:24px;font-weight:600">${fmt(topE)} ${u}</div></div><div><div class="tiny">Best set</div><div class="osw" style="font-size:24px;font-weight:600">${fmt(Math.round(fromKg(best.kg, u) * 10) / 10)} × ${best.r}</div></div></div>
${lineChart([{ pts: e1, color: '#F5F6FA' }, { pts: bs, color: '#8C9199', dash: true }], u)}
<div class="row small dim" style="gap:14px;margin-top:6px"><span>━ Est. 1RM</span><span>┅ Best set weight</span></div>${slot.vars.length > 1 ? '<div class="dim small" style="margin-top:4px">Each variation is tracked on its own.</div>' : ''}`;
  }
  const bwPts = S.bw.map((b) => ({ x: b.date, y: Math.round(fromKg(toKg(b.w, b.u), u) * 10) / 10 }));
  const vol = weekVolume();
  const volHtml = MUSCLES.map((m) => { const n = vol[m]; return `<div class="volrow"><span class="muted" style="text-transform:capitalize">${esc(m)}</span><div class="volbar"><div class="band" style="left:${10 / 25 * 100}%;width:${10 / 25 * 100}%"></div><div class="fill${n < 10 ? ' low' : ''}" style="width:${Math.min(100, n / 25 * 100)}%"></div></div><span class="osw" style="text-align:right;font-weight:600">${n}</span></div>`; }).join('');
  const recent = S.sessions.slice(-12).reverse();
  return `<div class="page">
<div class="between"><button class="iconbtn press" data-act="go" data-to="home" aria-label="Home">${CHEV_L}</button><h2>Progress</h2><span style="width:40px"></span></div>
<div class="gl card rise"><div class="tiny" style="margin-bottom:8px">Lifts</div>${liftHtml}</div>
<div class="gl card rise2"><div class="tiny" style="margin-bottom:8px">Weekly sets per muscle · last 7 days · target 10–20</div><div style="display:flex;flex-direction:column;gap:8px">${volHtml}</div>${volumeReady() ? '' : '<div class="dim small" style="margin-top:8px">Low-volume flags start after your first full week.</div>'}</div>
<div class="gl card rise2"><div class="between" style="margin-bottom:8px"><div class="tiny">Bodyweight</div><button class="pill press" style="min-height:32px;font-size:13px" data-act="bw">Log</button></div>${lineChart([{ pts: bwPts, color: '#F5F6FA' }], u)}</div>
<div class="gl card rise3"><div class="tiny" style="margin-bottom:4px">Recent workouts</div>${recent.length ? recent.map((s) => `<button class="listbtn press" data-act="session" data-id="${s.id}"><span>${esc(dayById(s.dayId).name)} <span class="dim">· ${dateStr(s.date)}</span></span><span class="muted small">${s.entries.reduce((n, e) => n + e.sets.length, 0)} sets ${CHEV_R}</span></button>`).join('') : '<div class="dim small">None yet.</div>'}</div>
</div>`;
}
function settingsPage() {
  const s = S.settings; const u = unit();
  return `<div class="page">
<div class="between"><button class="iconbtn press" data-act="go" data-to="home" aria-label="Home">${CHEV_L}</button><h2>Settings</h2><span style="width:40px"></span></div>
<div class="gl card rise between"><div><div style="font-weight:600">Units</div><div class="dim small">Weights convert and round to real plates, dumbbells and stack steps.</div></div>${seg('unit', ['lb', 'kg'], u === 'kg' ? 1 : 0, false, 'unit')}</div>
<div class="gl card rise between"><div><div style="font-weight:600">Smith bar weight</div><div class="dim small">Counted in every smith lift.</div></div><div class="row"><button class="iconbtn press" data-act="smith" data-d="-1" aria-label="Less">−</button><span class="osw" style="font-size:22px;font-weight:600;min-width:64px;text-align:center">${fmt(smithBase(u))} ${u}</span><button class="iconbtn press" data-act="smith" data-d="1" aria-label="More">+</button></div></div>
<div class="gl card rise2" style="display:flex;flex-direction:column;gap:12px"><div class="between"><div><div style="font-weight:600">Cut mode</div><div class="dim small">Flags lifts whose est. 1RM drops 5% or more from before the cut.</div></div><button class="switch${s.cut.on ? ' on' : ''}" data-act="cut" aria-label="Cut mode" aria-pressed="${s.cut.on}"></button></div>${s.cut.on ? `<div class="between"><span class="muted small">Cut started</span><input type="date" data-change="cutStart" value="${esc(s.cut.start || '')}"></div>` : ''}</div>
<div class="gl card rise2" style="display:flex;flex-direction:column;gap:10px"><div style="font-weight:600">Backup</div><div class="dim small">Everything lives only on this phone. Export a backup now and then, for example to iCloud Drive.</div><div class="row"><button class="pill light press" data-act="export">Export backup</button><button class="pill press" data-act="import">Import</button></div><input type="file" id="importFile" accept="application/json,.json" style="display:none" data-change="importFile"></div>
<div class="gl card rise3 between"><div><div style="font-weight:600">Rest times</div><div class="dim small">${Object.keys(s.rest).length} lifts have their own rest time.</div></div><button class="pill press" data-act="resetRest">Reset</button></div>
<div class="dim small" style="text-align:center;margin-top:8px">${S.sessions.length} workouts saved</div>
</div>`;
}

/* ---------------- Sheets ---------------- */
function dbUsual(e, u) {
  const h = varHistory(e.varId).filter((x) => x.eq === 'dumbbell').slice(-3);
  const counts = {}; for (const x of h) for (const s of x.sets) { const k = fmt(toU(s.w || 0, s.u, u, 'dumbbell')); counts[k] = (counts[k] || 0) + 1; }
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  if (best) return +best;
  const cur = num(e.sets[ui.edit.i].w); if (cur) return roundEq(cur, 'dumbbell', u);
  return u === 'kg' ? 22.5 : 50;
}
function weightSheet() {
  const sid = ui.edit.slotId; const e = entryFor(sid); const i = ui.edit.i; const u = uOf(e.sets[i]); const eq = e.eq;
  const cur = num(e.sets[i].w) || 0; const b0 = base(eq, u);
  const kind = isBarEq(eq) ? 'plate' : eq === 'dumbbell' ? 'db' : 'stack';
  let incs = '';
  if (kind === 'plate') {
    const steps = u === 'kg' ? [1.25, 2.5, 5, 10, 15, 20, 25] : [2.5, 5, 10, 15, 25, 35, 45, 55]; const max = steps[steps.length - 1];
    incs = steps.map((n, k) => `<button class="inc press" data-hold="addW" data-n="${n * 2}" aria-label="${ui.neg ? 'Remove' : 'Add'} a pair of ${n} ${u} plates"><div style="flex:1;display:flex;align-items:center;justify-content:center">${plateIcon(n, Math.round(30 + 20 * Math.sqrt(n / max)), plateCol(n, u), k)}</div><span>${ui.neg ? '−' : '+'}${n}</span></button>`).join('');
  } else if (kind === 'db') {
    const st = stepOf('dumbbell', u); let c = cur > 0 ? roundEq(cur, 'dumbbell', u) : dbUsual(e, u); c = Math.max(c, st * 3);
    const stepKey = (k) => `<button class="inc press" data-hold="stepW" data-n="${k * st}" aria-label="${k < 0 ? 'Lighter' : 'Heavier'} by ${st} ${u}" style="flex:0 0 38px;width:38px;justify-content:center;font-size:15px">${k < 0 ? '−' : '+'}${st}</button>`;
    incs = stepKey(-1) + [-2, -1, 0, 1, 2].map((k) => c + k * st).map((n) => `<button class="inc press${Math.abs(n - cur) < 0.01 ? ' sel' : ''}" data-act="setW" data-w="${n}" aria-label="Set to ${n} ${u}" style="flex:1 1 0;width:auto;min-width:0"><div style="flex:1;display:flex;align-items:center;justify-content:center;max-width:100%;overflow:hidden">${dbIcon(u === 'kg' ? n / LB : n)}</div><span>${fmt(n)}</span></button>`).join('') + stepKey(1);
  } else {
    const steps = u === 'kg' ? [1.25, 2.5, 5, 7.5, 10] : [2.5, 5, 10, 15, 20]; const ub = u === 'kg' ? 2.5 : 5;
    incs = steps.map((n) => `<button class="inc press" data-hold="addW" data-n="${n}" aria-label="${ui.neg ? 'Remove' : 'Add'} ${n} ${u}"><div style="flex:1;display:flex;align-items:center;justify-content:center">${stackIcon(n / ub)}</div><span>${ui.neg ? '−' : '+'}${n}</span></button>`).join('');
  }
  const sideList = isBarEq(eq) ? sidePlates(e.sets[i], eq, u) : [];
  const sub = isBarEq(eq) ? (eq === 'smith' ? 'Smith bar ' : 'Bar ') + fmt(b0) + (sideList.length ? ' + ' + sideList.map(fmt).join(', ') + ' each side' : ', no plates') + ' · plates go on and off in pairs' : eq === 'dumbbell' ? 'Per dumbbell' + (cur > 0 ? '' : ' · centred on your usual') : eq === 'bw' ? 'Added weight on top of bodyweight' : 'Stack or pin weight';
  const eqs = ['barbell', 'dumbbell', 'smith', 'cuff', 'cable', 'machine'];
  return `<div class="between" style="padding:0 4px;align-items:center"><div style="display:flex;flex-direction:column;min-width:0"><span class="small" style="font-size:12px;color:rgba(245,246,250,0.6)">Set ${i + 1} · weight (${u})</span><span class="bignum">${e.sets[i].w !== '' ? esc(e.sets[i].w) : '0'}</span><span style="font-size:12px;color:rgba(245,246,250,0.6)">${esc(sub)}</span></div>
<div class="row" style="gap:6px;flex:none"><button class="pill ghost press" data-act="clearW" style="padding:0 12px;font-size:13px">Clear</button>${kind !== 'db' ? `<button class="pill ghost press" data-act="sign" aria-label="Switch between adding and removing" style="min-width:48px;padding:0;font-size:15px;font-weight:700;${ui.neg ? 'background:rgba(255,80,80,0.3)' : ''}">${ui.neg ? '−' : '+'}</button>` : ''}<button class="pill orange press" data-act="close" style="padding:0 18px;font-size:15px">Done</button></div></div>
${kind === 'plate' ? `<div style="margin:-2px 0 -4px">${barSvg('sh', e.sets[i], eq, u, true, false)}</div>` : ''}
<div class="incrow" style="justify-content:${kind === 'plate' ? 'flex-start' : 'space-between'}${kind === 'db' ? ';gap:4px' : ''}">${incs}</div>
${eq === 'bw' ? '' : `<div class="eqgrid">${eqs.map((k) => `<button class="eqbtn press${eq === k ? ' on' : ''}" data-act="eq" data-eq="${k}">${EQ_ICONS[k][1]}<span>${EQ_ICONS[k][0]}</span></button>`).join('')}</div>`}`;
}
function stepSheet(label, val, sub, holdAct, steps, doneAct, clearAct) {
  return `<div class="between" style="padding:0 4px"><div style="display:flex;flex-direction:column"><span style="font-size:12px;color:rgba(245,246,250,0.6)">${esc(label)}</span>${sub ? `<span style="font-size:12px;color:rgba(245,246,250,0.6)">${esc(sub)}</span>` : ''}</div>
<div class="row" style="gap:6px">${clearAct ? `<button class="pill ghost press" data-act="${clearAct}" style="padding:0 12px;font-size:13px">Clear</button>` : ''}<button class="pill orange press" data-act="${doneAct}" style="padding:0 18px;font-size:15px">Done</button></div></div>
<div style="display:grid;grid-template-columns:1fr 1fr 1.4fr 1fr 1fr;gap:6px;align-items:center">
<button class="key press" data-hold="${holdAct}" data-n="${-steps[1]}" style="font-size:18px;background:rgba(255,255,255,0.06)">−${steps[1]}</button>
<button class="key press" data-hold="${holdAct}" data-n="${-steps[0]}" style="font-size:22px;background:rgba(255,255,255,0.12)">−${steps[0]}</button>
<div class="bignum" style="text-align:center;font-size:44px">${esc(val)}</div>
<button class="key press" data-hold="${holdAct}" data-n="${steps[0]}" style="font-size:22px;background:rgba(255,255,255,0.12)">+${steps[0]}</button>
<button class="key press" data-hold="${holdAct}" data-n="${steps[1]}" style="font-size:18px;background:rgba(255,255,255,0.06)">+${steps[1]}</button></div>`;
}
function sheetHtml() {
  const ed = ui.edit; if (!ed) return '';
  if (ed.kind === 'w') return weightSheet();
  if (ed.kind === 'r') { const e = entryFor(ed.slotId); const sl = SLOTS[ed.slotId]; return stepSheet('Set ' + (ed.i + 1) + ' · reps', e.sets[ed.i].r || '0', 'Target ' + sl.range[0] + '–' + sl.range[1], 'addR', [1, 5], 'close', 'clearR'); }
  if (ed.kind === 'bw') return stepSheet('Bodyweight (' + unit() + ')', fmt(ed.val), 'Saved for today', 'addBw', [0.1, 1], 'saveBw', '');
  if (ed.kind === 'finish') {
    const a = S.active; const n = doneCount(a);
    return `<div style="padding:4px 4px 0"><h2 style="font-size:22px">Finish ${esc(dayById(a.dayId).name)}?</h2><div class="muted small" style="margin-top:4px">${n ? n + ' sets logged. Only sets marked done are saved.' : 'No sets marked done yet, so nothing will be saved.'}</div></div>
<button class="pill light press" data-act="doFinish" style="min-height:50px;font-size:16px">${n ? 'Save workout' : 'End without saving'}</button>
<button class="pill press" data-act="close" style="min-height:46px">Keep going</button>${n ? '<button class="pill press" data-act="discard" style="min-height:46px;color:#FF6B6B">Discard workout</button>' : ''}`;
  }
  if (ed.kind === 'discard') return `<div style="padding:4px 4px 0"><h2 style="font-size:22px">Discard this workout?</h2><div class="muted small" style="margin-top:4px">The sets you logged today will be deleted.</div></div><button class="pill press" data-act="doDiscard" style="min-height:50px;color:#FF6B6B">Discard</button><button class="pill press" data-act="close" style="min-height:46px">Cancel</button>`;
  if (ed.kind === 'switchDay') {
    const a = S.active; const from = dayById(a.dayId).name; const to = dayById(ed.day).name; const n = doneCount(a);
    return `<div style="padding:4px 4px 0"><h2 style="font-size:22px">Start ${esc(to)} instead?</h2><div class="muted small" style="margin-top:4px">${esc(from)} is in progress${n ? ' with ' + n + ' sets. Those get saved first.' : ' with no sets done.'}</div></div><button class="pill light press" data-act="doSwitch" data-day="${ed.day}" style="min-height:50px">Start ${esc(to)}</button><button class="pill press" data-act="close" style="min-height:46px">Cancel</button>`;
  }
  if (ed.kind === 'list') {
    const a = S.active; const day = dayById(a.dayId);
    return `<div class="between" style="padding:0 4px"><h2>${esc(day.name)}</h2><button class="pill orange press" data-act="close">Done</button></div><div>${day.slots.map((sid, k) => { const e = a.entries[sid]; const d = e ? e.sets.filter((s) => s.done).length : 0; const sl = SLOTS[sid]; return `<button class="listbtn press" data-act="jump" data-k="${k}"><span style="${k === a.idx ? 'font-weight:700' : ''}">${esc(sl.name)}${sl.optional ? ' <span class="dim small">optional</span>' : ''}</span><span class="small ${d >= sl.sets ? '' : 'muted'}">${d}/${sl.sets}</span></button>`; }).join('')}</div>`;
  }
  if (ed.kind === 'session') {
    const s = S.sessions.find((x) => x.id === ed.id); if (!s) return '';
    const u = unit();
    return `<div class="between" style="padding:0 4px"><div><h2>${esc(dayById(s.dayId).name)}</h2><div class="dim small">${new Date(s.date).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div></div><button class="pill orange press" data-act="close">Done</button></div>
<div>${s.entries.map((e) => { const x = varById(e.varId); return `<div class="listbtn" style="min-height:40px"><span>${esc(SLOTS[e.slotId].name)}${x && x.v.name ? ' <span class="dim small">' + esc(x.v.name) + '</span>' : ''}</span><span class="muted small">${e.sets.map((t) => fmt(toU(t.w, t.u, u, e.eq)) + '×' + t.r).join(', ')}</span></div>`; }).join('')}</div>
${ed.confirm ? `<button class="pill press" data-act="delSession" data-id="${s.id}" style="min-height:46px;color:#FF6B6B">Tap again to delete for good</button>` : `<button class="pill press" data-act="delAsk" style="min-height:46px;color:#FF6B6B">Delete this workout</button>`}`;
  }
  if (ed.kind === 'import') return `<div style="padding:4px 4px 0"><h2 style="font-size:22px">Replace all data?</h2><div class="muted small" style="margin-top:4px">The backup has ${ed.data.sessions.length} workouts. What's on this phone now gets replaced.</div></div><button class="pill light press" data-act="doImport" style="min-height:50px">Replace with backup</button><button class="pill press" data-act="close" style="min-height:46px">Cancel</button>`;
  return '';
}

/* ---------------- DOM morph: keep unchanged elements so presses and transitions survive re-renders ---------------- */
function morphAttrs(a, b) {
  for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of Array.from(b.attributes)) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
}
function morphKids(a, b) {
  const ak = Array.from(a.childNodes), bk = Array.from(b.childNodes);
  for (let i = 0; i < bk.length; i++) {
    const x = ak[i], y = bk[i];
    if (!x) { a.appendChild(y); continue; }
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { a.replaceChild(y, x); continue; }
    if (x.nodeType === 3 || x.nodeType === 8) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
    if (x.nodeType !== 1 || x.nodeName === 'INPUT' || x.nodeName === 'SELECT') { a.replaceChild(y, x); continue; }
    morphAttrs(x, y); morphKids(x, y);
  }
  for (let i = ak.length - 1; i >= bk.length; i--) a.removeChild(ak[i]);
}
function morph(el, html) { const t = document.createElement('div'); t.innerHTML = html; morphKids(el, t); }

/* ---------------- Render ---------------- */
function render() {
  if (ui.route === 'workout' && !S.active) ui.route = 'home';
  const app = document.getElementById('app');
  if (ui.prev !== ui.route + (S.active ? S.active.idx : '')) { ui.enter = true; app.scrollTop = 0; }
  ui.prev = ui.route + (S.active ? S.active.idx : '');
  const page = ui.route === 'workout' ? workoutPage() : ui.route === 'progress' ? progressPage() : ui.route === 'settings' ? settingsPage() : homePage();
  if (ui.enter) app.innerHTML = page; else morph(app, page);
  const sheet = document.getElementById('sheet'); const scrim = document.getElementById('scrim');
  const html = sheetHtml();
  if (html) { if (!sheet.classList.contains('open') || ui.edit.kind !== ui.lastKind) sheet.innerHTML = html; else morph(sheet, html); }
  ui.lastKind = ui.edit ? ui.edit.kind : null;
  sheet.classList.toggle('open', !!html); scrim.classList.toggle('open', !!html);
  sheet.setAttribute('aria-hidden', html ? 'false' : 'true');
  if (ui.slide) {
    document.querySelectorAll(`[data-slide="${ui.slide.key}"]`).forEach((el) => {
      el.style.transition = 'none'; el.style.transform = ui.slide.from; void el.offsetWidth; el.style.transition = ''; el.style.transform = el.dataset.to;
    });
    ui.slide = null;
  }
  ui.anim = null; ui.enter = false;
}
function go(route) { ui.route = route; ui.edit = null; render(); }
function openSheet(ed) { ui.edit = ed; ui.neg = false; render(); }

/* ---------------- Actions ---------------- */
function setW(slotId, i, v) {
  const e = entryFor(slotId); const old = e.sets[i].w; const su = uOf(e.sets[i]);
  const pl = arguments[3] || null;
  e.sets[i].w = v; e.sets[i].pl = pl;
  for (let j = i + 1; j < e.sets.length; j++) if (!e.sets[j].done && uOf(e.sets[j]) === su && (e.sets[j].w === old || e.sets[j].w === '')) { e.sets[j].w = v; e.sets[j].pl = pl ? pl.slice() : null; }
  save();
}
const A = {
  go: (d) => go(d.to),
  start: (d) => {
    if (S.active) { if (S.active.dayId === d.day) return go('workout'); return openSheet({ kind: 'switchDay', day: d.day }); }
    startDay(d.day);
  },
  doSwitch: (d) => { saveActive(); startDay(d.day); },
  resume: () => go('workout'),
  unit: (d) => {
    const to = d.i === '1' ? 'kg' : 'lb'; const from = unit(); if (to === from) return;
    S.settings.unit = to;
    // Logged sets keep the weight and unit they were done at; sets still to do convert to the new unit.
    if (S.active) for (const k in S.active.entries) {
      const e = S.active.entries[k];
      e.sets.forEach((s) => {
        if (s.done) { if (!s.u) s.u = from; return; }
        const n = num(s.w); if (n != null) s.w = fmt(toU(n, s.u || from, to, e.eq));
        delete s.u; s.pl = null;
      });
    }
    ui.slide = { key: 'unit', from: `translateX(${from === 'kg' ? 100 : 0}%)` }; save(); render();
  },
  variant: (d) => {
    const sid = curSlotId(); const slot = SLOTS[sid]; const e = entryFor(sid); const k = +d.i; const v = slot.vars[k];
    if (v.id === e.varId) return;
    const old = slot.vars.findIndex((x) => x.id === e.varId);
    const fresh = makeEntry(slot, v.id);
    if (e.sets.some((s) => s.done)) { e.varId = v.id; e.eq = fresh.eq; e.sets.forEach((s, i) => { if (!s.done) { s.w = fresh.sets[i].w; s.pl = null; delete s.u; } }); }
    else S.active.entries[sid] = fresh;
    S.settings.slotVar[sid] = v.id; ui.slide = { key: 'var', from: `translateX(${old * 100}%)` }; save(); render();
  },
  toggle: (d) => {
    const sid = curSlotId(); const e = entryFor(sid); const i = +d.i; const s = e.sets[i];
    s.done = !s.done;
    if (s.done) {
      if (!s.u) s.u = unit();
      if (s.w === '') s.w = fmt(base(e.eq, s.u));
      if (s.r === '') { const lr = lastReps(e, i); s.r = String(lr != null ? lr : SLOTS[sid].range[0]); s.ar = true; }
      startRest(sid); ui.anim = { slotId: sid, i };
    }
    save(); render();
  },
  editW: (d) => openSheet({ kind: 'w', slotId: curSlotId(), i: +d.i }),
  editR: (d) => {
    const sid = curSlotId(); const e = entryFor(sid); const i = +d.i;
    if (e.sets[i].r === '') { const lr = lastReps(e, i); e.sets[i].r = String(lr != null ? lr : SLOTS[sid].range[0]); }
    delete e.sets[i].ar; save();
    openSheet({ kind: 'r', slotId: sid, i });
  },
  setW: (d) => { setW(ui.edit.slotId, ui.edit.i, fmt(+d.w)); render(); },
  clearW: () => { const e = entryFor(ui.edit.slotId); setW(ui.edit.slotId, ui.edit.i, fmt(base(e.eq, uOf(e.sets[ui.edit.i])))); render(); },
  clearR: () => { const s = entryFor(ui.edit.slotId).sets[ui.edit.i]; s.r = ''; delete s.ar; save(); ui.edit = null; render(); },
  sign: () => { ui.neg = !ui.neg; render(); },
  eq: (d) => {
    const e = entryFor(ui.edit.slotId); const k = d.eq; if (k === e.eq) return;
    e.sets.forEach((s) => { const u = uOf(s); const ob = base(e.eq, u), nb = base(k, u); const n = num(s.w); s.w = n == null ? (nb ? fmt(nb) : '') : fmt(Math.max(nb, n - ob + nb)); s.pl = null; });
    e.eq = k; S.settings.eq[e.varId] = k; save(); render();
  },
  close: () => { ui.edit = null; render(); },
  finish: () => openSheet({ kind: 'finish' }),
  doFinish: () => { const name = dayById(S.active.dayId).name; const ok = saveActive(); ui.edit = null; go('home'); toast(ok ? name + ' saved' : 'Nothing logged'); },
  discard: () => openSheet({ kind: 'discard' }),
  doDiscard: () => { S.active = null; save(); ui.edit = null; go('home'); toast('Workout discarded'); },
  prevEx: () => { if (S.active.idx > 0) { S.active.idx--; save(); render(); } },
  nextEx: () => { const day = dayById(S.active.dayId); if (S.active.idx < day.slots.length - 1) { S.active.idx++; save(); render(); } },
  list: () => openSheet({ kind: 'list' }),
  jump: (d) => { S.active.idx = +d.k; ui.edit = null; save(); render(); },
  skipRest: () => { if (S.active) { S.active.rest = null; save(); render(); } },
  useSug: (d) => { const e = entryFor(curSlotId()); e.sets.forEach((s) => { if (!s.done) { s.w = d.w; s.pl = null; delete s.u; } }); save(); render(); toast('Weights set to ' + d.w + ' ' + unit()); },
  bw: () => { const l = S.bw[S.bw.length - 1]; const u = unit(); openSheet({ kind: 'bw', val: l ? Math.round(fromKg(toKg(l.w, l.u), u) * 10) / 10 : (u === 'kg' ? 75 : 165) }); },
  saveBw: () => {
    const today = new Date().toDateString();
    S.bw = S.bw.filter((b) => new Date(b.date).toDateString() !== today);
    S.bw.push({ date: Date.now(), w: Math.round(ui.edit.val * 10) / 10, u: unit() }); S.bw.sort((a, b) => a.date - b.date);
    save(); ui.edit = null; render(); toast('Bodyweight saved');
  },
  session: (d) => openSheet({ kind: 'session', id: d.id }),
  delAsk: () => { ui.edit.confirm = true; render(); },
  delSession: (d) => { S.sessions = S.sessions.filter((s) => s.id !== d.id); save(); ui.edit = null; render(); toast('Workout deleted'); },
  smith: (d) => {
    const u = unit();
    if (u === 'kg') S.settings.smithLb = Math.round(Math.max(0, smithBase('kg') + 0.5 * +d.d) / LB * 100) / 100;
    else S.settings.smithLb = Math.max(0, smithBase('lb') + 2.5 * +d.d);
    save(); render();
  },
  cut: () => { const c = S.settings.cut; c.on = !c.on; if (c.on && !c.start) c.start = new Date().toISOString().slice(0, 10); save(); render(); },
  resetRest: () => { S.settings.rest = {}; save(); render(); toast('Rest times back to default'); },
  export: async () => {
    const name = 'lift-log-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Lift log backup' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
  import: () => document.getElementById('importFile').click(),
  doImport: () => { const d = normalize(ui.edit.data); if (!d) { toast('That file is not a lift log backup'); return; } S = d; noSave = false; save(); ui.edit = null; go('home'); toast('Backup restored'); },
};
const HOLD = {
  addW: (n) => {
    const e = entryFor(ui.edit.slotId); const s = e.sets[ui.edit.i]; const u = uOf(s); const cur = num(s.w) || 0; const b = base(e.eq, u);
    if (!isBarEq(e.eq)) { setW(ui.edit.slotId, ui.edit.i, fmt(Math.max(b, cur + (ui.neg ? -n : n)))); return; }
    // Bar: n is the pair, so one plate of n/2 goes on or comes off each side.
    const p = n / 2; let pl = sidePlates(s, e.eq, u);
    if (!ui.neg) pl.push(p);
    else {
      let k = pl.lastIndexOf(p);
      if (k < 0) { // that plate isn't on the bar: take the same weight off each side
        const have = pl.reduce((a, c) => a + c, 0);
        if (have < p - 0.001) { toast(have ? 'Only ' + fmt(have) + ' ' + u + ' on each side' : 'No plates on the bar'); return; }
        pl = greedyPlates(have - p, u);
      } else pl.splice(k, 1);
    }
    pl.sort((x, y) => y - x);
    const side = pl.reduce((a, c) => a + c, 0);
    setW(ui.edit.slotId, ui.edit.i, fmt(b + side * 2), pl);
  },
  addR: (n) => { const s = entryFor(ui.edit.slotId).sets[ui.edit.i]; s.r = String(Math.max(0, (parseInt(s.r, 10) || 0) + n)); delete s.ar; save(); },
  stepW: (n) => { const e = entryFor(ui.edit.slotId); const s = e.sets[ui.edit.i]; const u = uOf(s); const st = stepOf('dumbbell', u); const cur = num(s.w) || 0; setW(ui.edit.slotId, ui.edit.i, fmt(Math.max(st, roundEq(cur, 'dumbbell', u) + n))); },
  addBw: (n) => { ui.edit.val = Math.max(0, Math.round((ui.edit.val + n) * 10) / 10); },
  rest: (n) => {
    const r = S.active.rest; const rem = restRemaining();
    if (r && rem === 0) S.active.rest = null; // rest is over: the buttons change this lift's rest time again
    const live = S.active.rest; const sid = live ? live.slotId : curSlotId();
    const cur = restFor(sid); S.settings.rest[sid] = Math.max(15, Math.min(600, cur + n));
    if (live) {
      live.end = Math.max(Date.now(), live.end + n * 1000);
      live.total = Math.max(1, live.total + n, Math.ceil((live.end - Date.now()) / 1000));
      live.alerted = false;
    }
    save(); tick();
  },
};

/* ---------------- Events ---------------- */
['pointerdown', 'touchend', 'click'].forEach((t) => document.addEventListener(t, unlockAudio, { passive: true, capture: true }));
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
  const f = A[el.dataset.act]; if (f) f(el.dataset, el);
});
document.getElementById('scrim').addEventListener('click', () => { ui.edit = null; render(); });
/* A hold button acts on release (a tap), or repeats while held still. A finger that moves, or a scroll, cancels it. */
let holdT = null, holdI = null, hold = null;
function stopHold() { clearTimeout(holdT); clearInterval(holdI); holdT = holdI = null; hold = null; }
document.addEventListener('pointerdown', (ev) => {
  const el = ev.target.closest('[data-hold]'); stopHold(); if (!el) return;
  const f = HOLD[el.dataset.hold]; const n = +(el.dataset.n || el.dataset.d);
  const fire = () => { if (!el.isConnected || (el.dataset.hold !== 'rest' && !ui.edit)) { stopHold(); return false; } f(n); render(); return true; };
  hold = { x: ev.clientX, y: ev.clientY, fire, fired: false, id: ev.pointerId };
  holdT = setTimeout(() => { if (!hold) return; hold.fired = true; if (hold.fire()) holdI = setInterval(() => hold && hold.fire(), 110); }, 420);
});
window.addEventListener('pointermove', (ev) => {
  if (hold && ev.pointerId === hold.id && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 10) stopHold();
}, true);
window.addEventListener('pointerup', (ev) => { if (hold && ev.pointerId === hold.id && !hold.fired) hold.fire(); stopHold(); }, true);
window.addEventListener('pointercancel', stopHold, true);
document.addEventListener('scroll', stopHold, true);
window.addEventListener('blur', stopHold);
document.addEventListener('contextmenu', (ev) => { if (ev.target.closest('[data-hold]')) ev.preventDefault(); });
document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-change]'); if (!el) return;
  const k = el.dataset.change;
  if (k === 'progVar') { ui.progVar = el.value; render(); }
  if (k === 'cutStart') { S.settings.cut.start = el.value; save(); render(); }
  if (k === 'importFile') {
    const file = el.files && el.files[0]; if (!file) return;
    file.text().then((t) => {
      const d = JSON.parse(t);
      if (!normalize(d) || !Array.isArray(d.sessions)) throw new Error('bad');
      openSheet({ kind: 'import', data: d });
    }).catch(() => toast('That file is not a lift log backup'));
    el.value = '';
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  try { if (actx && actx.state !== 'running') actx.resume(); } catch (e) { /* ignore */ }
  tick(); if (ui.route === 'workout') render();
});

render();
if (loadNote) toast(loadNote);
if ('serviceWorker' in navigator) {
  // When a new version installs, reload once so the home-screen app picks up fixes right away.
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {}));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
