{
'use strict';
/* =====================================================================
   STUDY QUEST ENGINE  —  shared by every app in the series.
   Everything exam-specific (theme, cast, story, notes, cards, questions,
   labs, ranks, exam rules) lives in pack.json.
   ===================================================================== */
const $ = s => document.querySelector(s), VIEW = $('#view');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a, n) => shuffle(a.slice()).slice(0, n);
const dayNum = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const dayStr = n => { const d = new Date(n * 864e5); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
const parseDay = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const fmtPts = s => { const m = /^([^:]{2,48}):\s(.+)$/.exec(s); return m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(s); };
const norm = s => String(s || '').toLowerCase().trim().replace(/\s+/g, ' ');

/* ============ pack + derived lookups ============ */
let P = null, D = null, KEY = 'studyquest', EX = {}, DOMC = {}, DOMN = {}, RANKS = [[1, 'Recruit']];
let CARD = {}, Q = {}, OB = {}, CBYO = {}, QBYO = {}, ORDER = [], NODE = {};

/* ============ state ============ */
const DEF = () => ({v:1, xp:0, srs:{}, qs:{}, read:{}, badges:{}, bosses:{}, best:{}, exams:[], exam:null, custom:[], cq:[], story:{},
  day:{date:'', xp:0, cards:0, qc:0, read:0, boss:0, blitz:0, lab:0, match:0, story:0, blitzBest:0, newDone:0, goalHit:0, mis:{}},
  streak:{n:0, last:''}, stats:{reviews:0, comboBest:0, ai:0, perfectLab:0}, set:{newPerDay:20, goal:200, sound:1, reverse:0, exam:EX.date || ''}, upd:0});
let S = DEF();
/* fix(): fills in missing fields and drops anything malformed, so an old save or a bad backup code can't break the app */
const OKID = x => typeof x === 'string' && /^[\w.:-]{1,64}$/.test(x);
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
function fix(o) {
  const d = DEF(); if (!isObj(o)) return d;
  for (const k in d) {
    if (o[k] == null) o[k] = d[k];
    else if (Array.isArray(d[k])) { if (!Array.isArray(o[k])) o[k] = d[k]; }
    else if (isObj(d[k])) o[k] = isObj(o[k]) ? Object.assign({}, d[k], o[k]) : d[k];
    else if (typeof d[k] === 'number' && !Number.isFinite(o[k])) o[k] = d[k];
  }
  o.custom = o.custom.filter(c => isObj(c) && OKID(c.id) && typeof c.q === 'string' && typeof c.a === 'string').map(c => Object.assign(c, {o:String(c.o || '')}));
  o.cq = o.cq.filter(q => isObj(q) && OKID(q.id) && typeof q.q === 'string' && Array.isArray(q.o) && q.o.length >= 2 && q.o.every(x => typeof x === 'string') && Number.isInteger(q.a) && q.a >= 0 && q.a < q.o.length).map(q => Object.assign(q, {e:String(q.e || '')}));
  o.exams = o.exams.filter(e => isObj(e) && Number.isFinite(e.ts));
  ['srs', 'qs', 'story'].forEach(f => { for (const k in o[f]) if (!isObj(o[f][k])) delete o[f][k]; });
  if (o.exam && !(isObj(o.exam) && Array.isArray(o.exam.ids) && Array.isArray(o.exam.orders) && isObj(o.exam.ans) && o.exam.ids.length === o.exam.orders.length && o.exam.ids.length)) o.exam = null;
  if (!isObj(o.day.mis)) o.day.mis = {};
  return o;
}
let syncT = null;
function save() { S.upd = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} clearTimeout(syncT); syncT = setTimeout(pushSync, 3500); }
function ensureDay() { const t = dayStr(dayNum()); if (S.day.date !== t) S.day = Object.assign(DEF().day, {date:t}); }

/* ---- per-person cloud sync ---- */
let DBREF = null, REMOTE_OK = false, SYNC = 'device', AI = null, DBH = null, UID = null;
/* each campaign keeps its own progress: its own localStorage key (pack meta.id) and its own private cloud doc */
function bindSync() { REMOTE_OK = false; SYNC = 'device'; DBREF = null; if (DBH && UID) { DBREF = DBH.doc('data/users/' + UID + '/' + (CAMP && CAMP.doc || 'progress')); pullSync(); } }
function mergeState(a, b) {
  const nw = (a.upd || 0) >= (b.upd || 0) ? a : b, od0 = nw === a ? b : a;
  const r = fix(JSON.parse(JSON.stringify(nw)));
  /* a reset on any device wins over older data from another device */
  const rst = {}; [a.rst || {}, b.rst || {}].forEach(x => { for (const k in x) rst[k] = Math.max(rst[k] || 0, x[k]); }); r.rst = rst;
  const ou = od0.upd || 0, od = Object.assign({}, od0);
  if (ou < (rst.all || 0)) return r;
  if (ou < (rst.cards || 0)) od.srs = {};
  if (ou < (rst.tests || 0)) { od.qs = {}; od.exams = []; }
  if (ou < (rst.story || 0)) { od.story = {}; od.bosses = {}; }
  for (const k in od.srs || {}) if (!r.srs[k] || (od.srs[k].t || 0) > (r.srs[k].t || 0)) r.srs[k] = od.srs[k];
  for (const k in od.qs || {}) if (!r.qs[k] || (od.qs[k].t || 0) > (r.qs[k].t || 0)) r.qs[k] = od.qs[k];
  ['read', 'badges', 'bosses'].forEach(f => { for (const k in od[f] || {}) if (!r[f][k]) r[f][k] = od[f][k]; });
  for (const k in od.story || {}) if (!r.story[k] || (od.story[k].stars || 0) > (r.story[k].stars || 0)) r.story[k] = od.story[k];
  r.xp = Math.max(r.xp || 0, od.xp || 0);
  for (const k in od.best || {}) r.best[k] = Math.max(r.best[k] || 0, od.best[k]);
  const byId = (x, y) => { const m = {}; (x || []).concat(y || []).forEach(i => { if (i && i.id) m[i.id] = i; }); return Object.values(m); };
  r.custom = byId(od.custom, r.custom); r.cq = byId(od.cq, r.cq);
  const ex = {}; (od.exams || []).concat(r.exams || []).forEach(e => { ex[e.ts] = e; }); r.exams = Object.values(ex).sort((x, y) => y.ts - x.ts).slice(0, 25);
  r.stats.reviews = Math.max(r.stats.reviews || 0, (od.stats || {}).reviews || 0);
  r.stats.comboBest = Math.max(r.stats.comboBest || 0, (od.stats || {}).comboBest || 0);
  if (od.day && od.day.date === r.day.date) for (const k in od.day) if (typeof od.day[k] === 'number') r.day[k] = Math.max(r.day[k] || 0, od.day[k]);
  if ((od.streak || {}).last > r.streak.last) r.streak = od.streak;
  return r;
}
async function pullSync() {
  if (!DBREF) return; const ref = DBREF;
  try {
    const snap = await Promise.race([ref.get(), new Promise((_, j) => setTimeout(() => j(new Error('timeout')), 10000))]);
    if (ref !== DBREF) return;
    if (snap.exists) { const d = snap.data(); if (d && typeof d.s === 'string') { S = mergeState(S, fix(JSON.parse(d.s))); if (D) index(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} } REMOTE_OK = true; }
    else if (!(snap.metadata && snap.metadata.fromCache)) REMOTE_OK = true;
    if (REMOTE_OK) { SYNC = 'cloud'; if (!busy()) render(); else hud(); }
  } catch (e) {}
}
async function pushSync() {
  if (!DBREF) return; const ref = DBREF;
  if (!REMOTE_OK) { await pullSync(); if (!REMOTE_OK || ref !== DBREF) return; }
  try { await ref.set({s: JSON.stringify(S), u: Date.now()}); SYNC = 'cloud'; } catch (e) { SYNC = 'device'; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && DBREF && REMOTE_OK) { clearTimeout(syncT); pushSync(); } });
function connectCaps() {
  if (!window.claude || !window.claude.use) return;
  (async () => { try { const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); if (db && user) { const id = await user.id(); if (id) { DBH = db; UID = id; bindSync(); } } } catch (e) {} })();
  (async () => { try { AI = await window.claude.use('sample'); if (AI && !busy()) render(); } catch (e) {} })();
}

function index() {
  CARD = {}; CBYO = {}; Q = {}; QBYO = {};
  D.CARDS.concat(S.custom).forEach(c => { CARD[c.id] = c; (CBYO[c.o] = CBYO[c.o] || []).push(c); });
  D.QS.concat(S.cq).forEach(q => { Q[q.id] = q; (QBYO[q.ob] = QBYO[q.ob] || []).push(q); });
  (D.EXQ || []).forEach(q => { Q[q.id] = q; });
}
const allCards = () => D.CARDS.concat(S.custom);

/* ============ game systems ============ */
const need = L => 80 + 20 * L;
function lvl(xp) { let L = 1, acc = 0; while (xp >= acc + need(L)) { acc += need(L); L++; } return {L, into: xp - acc, need: need(L)}; }
const rank = L => RANKS.filter(r => L >= r[0]).pop()[1];
const weekIdx = d => Math.floor((d + 3) / 7);
const coversLeft = () => Math.max(0, 2 - (S.streak.cw === weekIdx(dayNum()) ? (S.streak.cu || 0) : 0));
const streakNow = () => { const t = dayNum(), l = parseDay(S.streak.last); if (l == null) return 0; const g = t - l; return g <= 1 || g - 1 <= coversLeft() ? S.streak.n : 0; };
const daysLeft = () => { const e = parseDay(S.set.exam); return e == null ? null : e - dayNum(); };
const mult = c => c >= 20 ? 3 : c >= 10 ? 2 : c >= 5 ? 1.5 : 1;

/* ============ sound: effects, boss music, background sound ============
   App-wide audio prefs (shared by every campaign) live in their own localStorage key. Everything is synthesised,
   so it works offline with no audio files. */
const AUKEY = 'bedrock-audio';
const AUDEF = {mute:0, vol:70, sfx:1, music:1, amb:'off', ambVol:40, haptic:1};
let AUP = Object.assign({}, AUDEF);
try { Object.assign(AUP, JSON.parse(localStorage.getItem(AUKEY) || '{}')); } catch (e) {}
const saveAud = () => { try { localStorage.setItem(AUKEY, JSON.stringify(AUP)); } catch (e) {} };
let AC = null, AG = null, NOISE = null;
function actx() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
    const g = n => { const x = AC.createGain(); x.connect(n); return x; };
    const master = g(AC.destination); AG = {master, sfx:g(master), mus:g(master), amb:g(master)};
    const b = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = b.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1; NOISE = b;
    applyAudio(); }
  if (AC.state === 'suspended' && document.visibilityState === 'visible') AC.resume().catch(() => {});
  return AC;
}
function applyAudio() {
  if (!AG) return; const t = AC.currentTime, v = AUP.vol / 100;
  AG.master.gain.setTargetAtTime(AUP.mute ? 0 : 1, t, .02);
  AG.sfx.gain.setTargetAtTime(AUP.sfx ? v * .9 : 0, t, .02);
  AG.mus.gain.setTargetAtTime(AUP.music ? v * .55 : 0, t, .05);
  AG.amb.gain.setTargetAtTime(AUP.amb === 'off' ? 0 : (AUP.ambVol / 100) * (MUS ? .35 : 1), t, .3);
}
const sfxOn = () => !AUP.mute && AUP.sfx && AUP.vol > 0;
function tone(fs, dur = .08, type = 'sine', vol = .12, opt = {}) {
  if (!sfxOn() || !actx()) return;
  const t = AC.currentTime + .005;
  fs.forEach((f, i) => { const o = AC.createOscillator(), g = AC.createGain(), st = t + i * dur * (opt.gap || 1);
    o.type = type; o.frequency.setValueAtTime(f, st); if (opt.slide) o.frequency.exponentialRampToValueAtTime(f * opt.slide, st + dur);
    g.gain.setValueAtTime(.0001, st); g.gain.exponentialRampToValueAtTime(vol, st + .008); g.gain.exponentialRampToValueAtTime(.0001, st + dur * (opt.tail || 1.6));
    o.connect(g); g.connect(AG.sfx); o.start(st); o.stop(st + dur * (opt.tail || 1.6) + .05); });
}
function noiseHit(dur, freq, vol, type = 'highpass', dest) {
  if (!actx()) return; const t = AC.currentTime, src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  src.buffer = NOISE; src.playbackRate.value = .8 + Math.random() * .4; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest || AG.sfx); src.start(t, Math.random() * 1.5); src.stop(t + dur + .02);
}
const SFX = {
  ok:() => tone([784, 1175], .07, 'sine', .14, {tail:3}),                       // soft two-note chime
  no:() => { tone([140], .14, 'triangle', .22, {slide:.55, tail:1.3}); if (sfxOn()) noiseHit(.06, 300, .05, 'lowpass'); }, // low thunk
  key:() => { if (sfxOn()) noiseHit(.025, 2500 + Math.random() * 1500, .05); },   // keyboard click
  flip:() => { if (sfxOn()) noiseHit(.05, 1400, .035, 'bandpass'); },
  blip:() => tone([1046], .03, 'sine', .06),
  combo:() => tone([659, 784, 988, 1319], .055, 'triangle', .1),
  lvl:() => { tone([523, 659, 784, 1047], .11, 'square', .05, {tail:1.2}); setTimeout(() => tone([1047, 1319, 1568], .16, 'triangle', .1, {gap:0, tail:4}), 470); },
  win:() => tone([523, 659, 784, 1047, 1319], .08, 'triangle', .1, {tail:2.2})
};
const buzz = n => { if (!AUP.haptic) return; try { navigator.vibrate && navigator.vibrate(n); } catch (e) {} };

/* boss fight loop: 16-step chiptune, scheduled ahead on the audio clock */
let MUS = null;
const BOSS_BASS = [45, 45, 57, 45, 48, 48, 60, 48, 43, 43, 55, 43, 44, 44, 56, 47];
const BOSS_LEAD = [69, 0, 72, 76, 0, 74, 72, 0, 67, 0, 71, 74, 0, 72, 71, 68];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function musNote(m, t, len, type, vol) { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = mtof(m);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(g); g.connect(AG.mus); o.start(t); o.stop(t + len + .02); }
function startBossMusic() {
  if (MUS || !AUP.music || AUP.mute || !actx()) return;
  const step = 60 / 150 / 2; let n = 0, next = AC.currentTime + .05;
  MUS = setInterval(() => { while (next < AC.currentTime + .25) { const k = n % 16, bar = Math.floor(n / 16) % 4;
      musNote(BOSS_BASS[k] + (bar === 3 ? 2 : 0), next, step * .9, 'square', .05);
      if (BOSS_LEAD[k] && bar % 2 === 1) musNote(BOSS_LEAD[k], next, step * .8, 'triangle', .06);
      if (k % 4 === 0) { const t = next, o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + .12); g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.0001, t + .14); o.connect(g); g.connect(AG.mus); o.start(t); o.stop(t + .16); }
      if (k % 2 === 1) noiseHit(.03, 6000, .025, 'highpass', AG.mus);
      next += step; n++; } }, 60);
  applyAudio();
}
function stopBossMusic() { if (MUS) { clearInterval(MUS); MUS = null; applyAudio(); } }
function syncMusic() { const boss = V.sub === 'boss' && V.b && !V.b.end && !V.b.over; if (boss && AUP.music && !AUP.mute) startBossMusic(); else stopBossMusic(); }

/* background sound: office hum, rain, lo-fi (no lyrics). Off by default. */
let AMB = null;
function stopAmb() { if (!AMB) return; clearInterval(AMB.timer); AMB.nodes.forEach(nd => { try { nd.stop ? nd.stop() : nd.disconnect(); } catch (e) {} }); AMB = null; }
function loopNoise(filterType, freq, q, vol, rate = 1) { const src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  src.buffer = NOISE; src.loop = true; src.playbackRate.value = rate; f.type = filterType; f.frequency.value = freq; if (q) f.Q.value = q; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(AG.amb); src.start(); return [src, g]; }
function startAmb() {
  stopAmb(); if (AUP.amb === 'off' || !actx()) { applyAudio(); return; }
  const nodes = [], kind = AUP.amb; let timer = null;
  if (kind === 'hum') {
    nodes.push(...loopNoise('lowpass', 320, 0, .5, .5));
    [60, 120].forEach((f, i) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; g.gain.value = i ? .012 : .03; o.connect(g); g.connect(AG.amb); o.start(); nodes.push(o, g); });
    nodes.push(...loopNoise('bandpass', 2200, 2, .02));
  } else if (kind === 'rain') {
    nodes.push(...loopNoise('bandpass', 1100, .6, .35));
    nodes.push(...loopNoise('highpass', 5000, 0, .06));
    timer = setInterval(() => { if (Math.random() < .5) noiseHit(.03 + Math.random() * .03, 1500 + Math.random() * 3000, .05 + Math.random() * .06, 'bandpass', AG.amb); }, 90);
  } else if (kind === 'lofi') {
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]], beat = 60 / 72; let n = 0, next = AC.currentTime + .1;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.connect(AG.amb); nodes.push(lp);
    nodes.push(...loopNoise('highpass', 3000, 0, .012));
    timer = setInterval(() => { while (next < AC.currentTime + .4) { const k = n % 16, ch = chords[Math.floor(n / 16) % 4];
        if (k === 0) ch.forEach(m => { const o = AC.createOscillator(), g = AC.createGain(); o.type = 'triangle'; o.frequency.value = mtof(m); o.detune.value = Math.random() * 8 - 4;
          g.gain.setValueAtTime(.0001, next); g.gain.exponentialRampToValueAtTime(.05, next + .4); g.gain.exponentialRampToValueAtTime(.0001, next + beat * 4); o.connect(g); g.connect(lp); o.start(next); o.stop(next + beat * 4 + .1); });
        if (k % 8 === 0 || k === 11) { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(90, next); o.frequency.exponentialRampToValueAtTime(40, next + .15); g.gain.setValueAtTime(.25, next); g.gain.exponentialRampToValueAtTime(.0001, next + .25); o.connect(g); g.connect(AG.amb); o.start(next); o.stop(next + .3); }
        if (k % 4 === 2) noiseHit(.04, 7000, .03, 'highpass', AG.amb);
        if (Math.random() < .08) noiseHit(.01, 2000, .05, 'highpass', AG.amb);
        next += beat / 4; n++; } }, 100);
  }
  AMB = {kind, nodes, timer}; applyAudio();
}
function syncAmb() { if (AUP.amb === 'off' || AUP.mute) stopAmb(); else if (!AMB || AMB.kind !== AUP.amb) startAmb(); }
document.addEventListener('pointerdown', () => { if (AUP.amb !== 'off' && !AUP.mute && !AMB) { actx(); syncAmb(); } }, {passive:true});
document.addEventListener('visibilitychange', () => { if (!AC) return; if (document.visibilityState === 'hidden') AC.suspend().catch(() => {}); else AC.resume().catch(() => {}); });
function setAud(k, v) { AUP[k] = v; saveAud(); actx(); applyAudio(); syncAmb(); syncMusic(); muteIcon(); }
function muteIcon() { const b = $('#hMute'); if (!b) return; b.setAttribute('aria-pressed', AUP.mute ? 'true' : 'false'); b.setAttribute('aria-label', AUP.mute ? 'Turn sound on' : 'Mute sound'); b.innerHTML = AUP.mute ? ICO.mute : ICO.spk; }

/* confetti for big moments (skipped when the device asks for reduced motion) */
function confetti(n = 70) {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const cols = ['var(--acc)', 'var(--d1)', 'var(--d2)', 'var(--d3)', 'var(--d4)', 'var(--ink)'];
  for (let k = 0; k < n; k++) { const i = document.createElement('i'); i.style.left = (Math.random() * 100) + '%'; i.style.background = cols[k % cols.length];
    i.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px'); i.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    i.style.animationDelay = (Math.random() * .35) + 's'; i.style.animationDuration = (1.4 + Math.random() * 1.1) + 's'; if (k % 3 === 0) i.style.borderRadius = '50%'; box.appendChild(i); }
  document.body.appendChild(box); setTimeout(() => box.remove(), 3200);
}
function celebrate(msg) { confetti(); SFX.lvl(); buzz([40, 30, 40, 30, 80]); if (msg) setTimeout(() => toast(msg), 300); }

/* numbers that count up after a render: <span data-count="N" data-ck="key"> */
const COUNTS = {};
function runCounts() {
  VIEW.querySelectorAll('[data-count]').forEach(el => { const to = +el.dataset.count, k = el.dataset.ck, from = COUNTS[k] == null ? to : COUNTS[k]; COUNTS[k] = to;
    if (from === to || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { el.textContent = to; return; }
    const t0 = performance.now(), d = 700; el.classList.add('counting');
    const tick = now => { const p = Math.min(1, (now - t0) / d), e = 1 - Math.pow(1 - p, 3); el.textContent = Math.round(from + (to - from) * e); if (p < 1) requestAnimationFrame(tick); else el.classList.remove('counting'); };
    el.textContent = from; requestAnimationFrame(tick); });
}
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2400); }
function popXP(n, x, y) { const p = document.createElement('div'); p.className = 'pop'; p.textContent = '+' + n; p.style.left = (x - 20) + 'px'; p.style.top = (y - 20) + 'px'; document.body.appendChild(p); setTimeout(() => p.remove(), 950); }

function addXP(n, x, y) {
  ensureDay(); n = Math.round(n); if (n <= 0) return;
  const before = lvl(S.xp).L; S.xp += n; S.day.xp += n;
  if (x != null) popXP(n, x, y);
  if (S.day.xp >= S.set.goal && !S.day.goalHit) {
    S.day.goalHit = 1; const t = dayNum(), l = parseDay(S.streak.last);
    if (l !== t) { const g = l == null ? 99 : t - l, cl = coversLeft();
      if (g === 1) S.streak.n++;
      else if (g > 1 && g - 1 <= cl) { const w = weekIdx(t); if (S.streak.cw !== w) { S.streak.cw = w; S.streak.cu = 0; } S.streak.cu = (S.streak.cu || 0) + g - 1; S.streak.n++; toast('Shift cover used: streak saved'); }
      else S.streak.n = 1;
      S.streak.last = dayStr(t); }
    toast('Daily goal reached. Streak: ' + S.streak.n);
  }
  const after = lvl(S.xp).L; if (after > before) levelUp(after);
  hud();
}
function levelUp(L) {
  SFX.lvl(); buzz([30, 40, 30]); confetti(50);
  const el = document.createElement('div'); el.className = 'lvup';
  el.innerHTML = `<div class="pan">${sprite('up')}<h1 class="ttl" style="color:var(--acc)">Level ${L}</h1><p class="sub" style="margin-inline:auto">You're now ${esc(rank(L))}.</p><button class="btn wide" style="margin-top:16px">Keep going</button></div>`;
  el.addEventListener('click', () => el.remove()); document.body.appendChild(el);
}
const MPOOL = [['cards',30,'Review 30 cards'],['cards',50,'Review 50 cards'],['qc',15,'Answer 15 questions correctly'],['qc',25,'Answer 25 questions correctly'],['story',1,'Finish a story mission'],['read',1,'Mark an objective as read'],['boss',1,'Defeat a boss'],['blitz',1,'Play a Blitz round'],['blitzBest',250,'Score 250+ in one Blitz round'],['lab',1,'Finish a lab'],['match',1,'Clear a Match board']];
function missions() { let s = dayNum() * 7919 % 233280; const out = []; let guard = 0;
  while (out.length < 3 && guard++ < 60) { s = (s * 9301 + 49297) % 233280; const m = MPOOL[Math.floor(s / 233280 * MPOOL.length)]; if (!out.some(o => o[0] === m[0])) out.push(m); }
  if (!out.some(o => o[0] === 'cards')) out[0] = MPOOL[0];
  return out;
}
function bump(k, v, isMax) {
  ensureDay(); S.day[k] = isMax ? Math.max(S.day[k] || 0, v) : (S.day[k] || 0) + v;
  missions().forEach(m => { const id = m[0] + m[1]; if ((S.day[m[0]] || 0) >= m[1] && !S.day.mis[id]) { S.day.mis[id] = 1; toast('Mission complete: ' + m[2] + '. +40 XP'); addXP(40); } });
}
let BADGES = [];
function buildBadges() {
  const bosses = P.story.bosses;
  BADGES = [
    ['boot','First boot','Review your first card', () => S.stats.reviews >= 1],
    ['c100','Warm cache','Review 100 cards', () => S.stats.reviews >= 100],
    ['c500','Hot swap','Review 500 cards', () => S.stats.reviews >= 500],
    ['k10','Overclocked','Hit a 10x card combo', () => S.stats.comboBest >= 10],
    ['k25','Liquid cooled','Hit a 25x card combo', () => S.stats.comboBest >= 25],
    ['m50','Mirrored','Master 50 cards', () => masteredCount() >= 50],
    ['m200','Fully patched','Master 200 cards', () => masteredCount() >= 200],
    ['act1','Act I clear','Finish act I of the story', () => actDone(1)],
    ['act3','Halfway home','Finish act III of the story', () => actDone(3)],
    ['end','Business card','Finish the whole story', () => ORDER.every(n => S.story[n.id])],
    ['3st','Perfect shift','Get 3 stars on a mission', () => Object.values(S.story).some(x => x.stars >= 3)],
  ].concat(bosses.map(b => ['b_' + b.id, b.name, 'Defeat ' + b.name, () => !!S.bosses[b.id]])).concat([
    ['bz','Speed runner','Score 300+ in Blitz', () => ['all', 'acr', 'cmd'].some(k => (S.best['bz_' + k] || 0) >= 300)],
    ['mk','Passing grade','Pass a mock exam', () => S.exams.some(e => e.scaled >= EX.pass_ && e.total >= 20)],
    ['lab','Lab rat','Get a lab 100% right', () => S.stats.perfectLab >= 1],
    ['s3','Uptime: 3 days','3-day streak', () => streakNow() >= 3],
    ['s7','Uptime: 7 days','7-day streak', () => streakNow() >= 7],
    ['rd','Read the manual','Read every objective', () => Object.keys(S.read).length >= D.OBJ.length],
    ['my','Field notes','Make your own card', () => S.custom.length >= 1],
    ['ai','Second opinion','Ask the AI tutor', () => S.stats.ai >= 1]]);
  const bn = P.badgeNames || {}; BADGES.forEach(b => { if (bn[b[0]]) { b[1] = bn[b[0]][0] || b[1]; b[2] = bn[b[0]][1] || b[2]; } });
}
function checkBadges() { BADGES.forEach(b => { if (!S.badges[b[0]] && b[3]()) { S.badges[b[0]] = Date.now(); setTimeout(() => { toast('Badge unlocked: ' + b[1]); SFX.win(); }, 400); } }); }
function badgeSvg(b, on) { return `<div class="badge ${on ? '' : 'off'}" title="${esc(b[2])}"><svg aria-hidden="true" viewBox="0 0 52 56"><path d="M26 2l22 12v28L26 54 4 42V14z" fill="${on ? 'var(--acc)' : 'var(--pan)'}" stroke="${on ? 'var(--acc-sh)' : 'var(--line)'}" stroke-width="3"/><text x="26" y="35" text-anchor="middle" font-family="VT323,monospace" font-size="20" fill="${on ? 'var(--acc-ink)' : 'var(--dim)'}">${esc(b[1].replace(/[^A-Za-z0-9 ]/g, '').split(' ').map(w => w[0]).join('').slice(0, 3).toUpperCase())}</text></svg><span>${esc(b[1])}</span></div>`; }

/* ============ SRS + mastery ============ */
const INT = [0, 1, 2, 4, 7, 12, 20, 35];
const ivl = n => n === 0 ? 'now' : n === 1 ? '1 day' : n + ' days';
function rateCard(id, r) {
  const t = dayNum(), isNew = !S.srs[id], s = S.srs[id] || {b:0, due:t, n:0, l:0, t:0};
  if (r === 0) { if (!isNew && s.b > 1) s.l++; s.b = 0; s.due = t; }
  else { s.b = Math.min(7, (isNew ? 0 : s.b) + (r === 2 ? 2 : 1)); s.due = t + INT[s.b]; }
  s.n++; s.t = Date.now(); S.srs[id] = s; if (isNew) S.day.newDone++;
}
const cm = id => S.srs[id] ? Math.min(1, S.srs[id].b / 4) : 0;
const masteredCount = () => Object.values(S.srs).filter(s => s.b >= 4).length;
function objM(oid) {
  const cs = CBYO[oid] || [], qs = QBYO[oid] || [];
  const c = cs.length ? cs.reduce((a, x) => a + cm(x.id), 0) / cs.length : 0;
  let n = 0, k = 0; qs.forEach(q => { const s = S.qs[q.id]; if (s) { n += s.n; k += s.c; } });
  const qa = n ? k / n : 0, rd = S.read[oid] ? 1 : 0;
  const m = qs.length ? .7 * c + .2 * qa + .1 * rd : .85 * c + .15 * rd;
  return {m, c, qa, rd, cs: cs.length, mastered: cs.filter(x => cm(x.id) >= 1).length, qn: qs.length, seen: n};
}
function domM(dom) { const os = D.OBJ.filter(o => o.dom === dom); return os.length ? os.reduce((a, o) => a + objM(o.id).m, 0) / os.length : 0; }
function qAcc(filter) { let n = 0, k = 0; for (const id in S.qs) { const q = Q[id]; if (q && (!filter || filter(q))) { n += S.qs[id].n; k += S.qs[id].c; } } return n ? Math.round(k / n * 100) : null; }
function recordQ(id, ok) { const s = S.qs[id] || {n:0, c:0}; s.n++; if (ok) s.c++; s.last = ok ? 1 : 0; s.t = Date.now(); S.qs[id] = s; if (ok) bump('qc', 1); }
const missedIds = () => Object.keys(S.qs).filter(id => S.qs[id].last === 0 && Q[id]);
function orderNew(cards) {
  const groups = {}; cards.forEach(c => (groups[c.o] = groups[c.o] || []).push(c));
  const weak = {}; D.OBJ.forEach(o => { const qs = QBYO[o.id] || []; let n = 0, w = 0; qs.forEach(q => { const s = S.qs[q.id]; if (s) { n += s.n; w += s.n - s.c; } if (q.wk) w += .2; }); weak[o.id] = n ? w / n : (qs.some(q => q.wk) ? .3 : 0); });
  const keys = Object.keys(groups).sort((a, b) => (weak[b] - weak[a]) || (objM(a).m - objM(b).m));
  keys.forEach(k => groups[k].sort((a, b) => (a.k === 'acr') - (b.k === 'acr')));
  const out = []; let more = true;
  while (more) { more = false; keys.forEach(k => { const g = groups[k]; if (g.length) { out.push(g.shift()); more = true; } }); }
  return out;
}
function buildQueue(filter, newCap) {
  const t = dayNum(), cs = allCards().filter(c => !filter || filter(c));
  const due = cs.filter(c => S.srs[c.id] && S.srs[c.id].due <= t).sort((a, b) => S.srs[a.id].due - S.srs[b.id].due || S.srs[a.id].b - S.srs[b.id].b);
  const nw = orderNew(cs.filter(c => !S.srs[c.id])).slice(0, Math.max(0, newCap));
  return {due, nw, ids: due.slice(0, 120).map(c => c.id).concat(nw.map(c => c.id))};
}
const newLeft = () => Math.max(0, S.set.newPerDay - S.day.newDone);
const dailyQ = () => buildQueue(c => c.k !== 'acr', newLeft());

/* ============ sprites ============ */
function sprite(key, cls = 'sprite') {
  const sp = P.sprites[key]; if (!sp) return '';
  let r = ''; sp.rows.forEach((row, y) => [...row].forEach((ch, x) => { const c = sp.pal[ch]; if (c) r += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${c}"/>`; }));
  return `<svg class="${cls}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
}
const portrait = who => { const c = P.cast[who] || {}; return `<div class="pt av" style="--c:${c.color || 'var(--acc)'}" aria-hidden="true">${esc((c.name || who || '?').trim()[0])}</div>`; };
const heart = on => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${on ? 'var(--bad)' : 'none'}" stroke="var(--bad)" stroke-width="2"><path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-3 4.5 4.5 0 0 1 8 3c0 6-8 11-8 11z"/></svg>`;
const BOSS = id => P.story.bosses.find(b => b.id === id);

/* ============ routing ============ */
const TABS = ['today', 'base', 'cards', 'learn', 'play', 'me', 'settings', 'about'];
let V = {tab:'today', sub:null}, TIMER = null;
const stopTimers = () => { clearInterval(TIMER); TIMER = null; stopRapid(); };
const busy = () => ['session', 'blitz', 'match', 'boss', 'drill', 'exam', 'mission'].includes(V.sub);
function setHash(t) { if (location.hash !== '#' + t) location.hash = t; }
function goTab(t) { stopTimers(); V = {tab:t, sub:null}; setHash(t); render(); window.scrollTo(0, 0); }
function go(sub, extra) { stopTimers(); V = Object.assign({tab:V.tab}, extra || {}, {sub}); render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== V.tab) { stopTimers(); V = {tab:t, sub:null}; render(); } });
function hud() {
  if (!P) return;
  const set = (q, v) => { const e = $(q); if (e) e.textContent = v; };
  set('#hBrand', P.meta.brand || 'BEDROCK');
  const cb = $('#hCamp'); if (cb) { cb.hidden = !(CAMPS && CAMPS.list.length > 1); set('#hCampL', CAMP ? CAMP.label : ''); }
  const g = $('#hMe'); if (g) g.setAttribute('aria-current', V.tab === 'me' ? 'page' : 'false');
  const gs = $('#hSet'); if (gs) gs.setAttribute('aria-current', V.tab === 'settings' ? 'page' : 'false');
}
const VIEWS = {};
function render() {
  if (!D) return;
  ensureDay(); hud();
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === V.tab ? 'page' : 'false'));
  document.body.classList.toggle('focus', V.sub === 'mission' && V.ms && V.ms.phase !== 'debrief');
  VIEW.innerHTML = (VIEWS[V.tab + ':' + V.sub] || VIEWS[V.tab])();
  if (V.sub === 'session') bindSwipe();
  runCounts(); syncMusic(); muteIcon();
  const sc = SC(); if (sc && sc.s.t === 'rapid' && sc.st.go && !sc.st.done && !RAPID) startRapid();
  const f = VIEW.querySelector('[data-autofocus]'); if (f) setTimeout(() => f.focus(), 30);
}

/* ============ shared bits ============ */
const backBtn = (label, act, extra = '') => `<button class="bk" data-act="${act}" ${extra}>\u2190 ${esc(label)}</button>`;
const domTag = d => `<span class="tag" style="background:${DOMC[d]}">${esc(DOMN[d])}</span>`;
const objTag = o => { const ob = OB[o]; return ob ? `<span class="tag" style="background:${DOMC[ob.dom]}">${esc(o)} ${esc(ob.t)}</span>` : ''; };
const bar = (v, color) => `<div class="bar"><i style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%;${color ? 'background:' + color : ''}"></i></div>`;
const aiBtn = (kind, id, label = 'Explain it') => AI ? `<button class="btn alt sm" data-act="ai" data-k="${kind}" data-id="${esc(id)}">${esc(label)}</button>` : '';
const dlgLine = l => { const c = P.cast[l[0]] || {name:l[0]}; return `<div class="dlg">${portrait(l[0])}<div><div class="nm" style="color:${c.color || 'var(--acc)'}">${esc(c.name)}</div><div class="tx">${esc(l[1])}</div></div></div>`; };

/* ============ STORY ============ */
function buildOrder() {
  ORDER = []; NODE = {};
  P.story.acts.forEach(a => {
    P.story.missions.filter(m => m.act === a.n).forEach(m => ORDER.push(Object.assign({kind:'m'}, m)));
    P.story.bosses.filter(b => b.act === a.n).forEach(b => ORDER.push(Object.assign({kind:'b', title:b.name}, b)));
  });
  ORDER.forEach((n, i) => { n.idx = i; NODE[n.id] = n; });
}
const nodeOpen = n => n.idx === 0 || !!S.story[ORDER[n.idx - 1].id];
const curNode = () => ORDER.find(n => !S.story[n.id]) || null;
const actDone = a => ORDER.filter(n => n.act === a).every(n => S.story[n.id]);
const actOf = n => P.story.acts.find(a => a.n === n.act);
const storyCount = () => ORDER.filter(n => S.story[n.id]).length;
const starStr = n => '\u2605'.repeat(n) + '\u2606'.repeat(3 - n);

function storyHero() {
  const n = curNode();
  if (!n) return `<div class="pan hero"><div class="act">Campaign complete</div><h1 class="ttl" style="margin-top:6px">${esc(P.meta.title)}</h1>
    <p class="sub">You finished every mission. Replay any of them for more stars, or keep your daily run going until exam day.</p>
    <div class="row sec"><button class="btn" data-act="storymap">Story map</button></div></div>`;
  const a = actOf(n), first = n.brief[0];
  return `<div class="pan hero"><div class="row" style="flex-wrap:nowrap;align-items:flex-start;gap:14px">
     ${n.kind === 'b' ? sprite(n.boss, 'sprite') : `<div class="pt" style="width:92px;height:92px;border-color:${(P.cast[first[0]] || {}).color}">${sprite((P.cast[first[0]] || {}).sprite, 'pt-s')}</div>`}
     <div><div class="act">Act ${a.n}: ${esc(a.title)}</div><h1 class="ttl" style="margin-top:2px">${esc(n.kind === 'b' ? 'Boss: ' + n.name : n.title)}</h1>
     <p class="sub" style="font-style:italic">\u201c${esc(first[1])}\u201d</p></div></div>
    ${n.kind === 'm' ? `<div class="row" style="margin-top:10px;gap:6px">${n.obj.map(objTag).join('')}</div>` : ''}
    <div style="margin-top:14px">${bar(storyCount() / ORDER.length)}</div>
    <p class="muted" style="font-size:14px;margin:6px 0 0">${storyCount()} of ${ORDER.length} story missions complete</p>
    <div class="row sec"><button class="btn" data-act="mission" data-id="${n.id}">${n.kind === 'b' ? 'Fight the boss' : storyCount() ? 'Continue the story' : 'Start your first shift'}</button><button class="btn alt" data-act="storymap">Story map</button></div></div>`;
}
VIEWS['base:map'] = () => `${backBtn('Story', 'storyhome')}<h1 class="ttl">${esc(P.meta.title)}</h1><p class="sub">${esc(P.meta.series || '')}</p>
  ${P.story.acts.map(a => { const ns = ORDER.filter(n => n.act === a.n); return `<div class="pan sec"><div class="row" style="justify-content:space-between"><h3 style="color:var(--acc)">Act ${a.n}: ${esc(a.title)}</h3><span class="muted" style="font-size:14px">${a.dom ? esc(DOMN[a.dom]) : 'All domains'}</span></div>
    <p class="muted" style="margin:6px 0 0">${esc(a.lore)}</p>
    <div class="nodes">${ns.map(n => { const done = S.story[n.id], open = nodeOpen(n), cur = curNode() === n; return `<button class="node ${done ? 'done' : ''} ${cur ? 'cur' : ''}" data-act="mission" data-id="${n.id}" ${open ? '' : 'disabled'}><i></i>${esc(n.kind === 'b' ? 'Boss: ' + n.name : n.title)}${done && n.kind === 'm' ? ' ' + starStr(done.stars) : ''}</button>`; }).join('')}</div></div>`; }).join('')}`;

function startMission(id) {
  const n = NODE[id]; if (!n || !nodeOpen(n)) { toast('Finish the earlier missions first'); return; }
  V = {tab:'base', sub:'mission', ms:{id, phase:'brief', li:1, i:0, st:null, mist:0, xp:0, checks:[], ci:0, cst:null}};
  setHash('base'); render(); window.scrollTo(0, 0);
}
/* ============ STEP RUNNER (missions, boss stages, labs) ============
   Classic types: choice, multi, order, cmd.
   Hardware/network types (reusable by any pack): match, seq, label, pick, tapline, rapid.
   Visual extras on any step: fig (pack diagram key), print (printout defect kind). */
function initSt(s) {
  const st = {done:false, ok:false};
  if (s.t === 'choice') st.order = shuffle(s.o.map((_, i) => i));
  if (s.t === 'multi') { st.order = shuffle(s.o.map((_, i) => i)); st.sel = {}; }
  if (s.t === 'order') { st.ord = shuffle(s.o.map((_, i) => i)); if (st.ord.every((v, i) => v === i)) st.ord.reverse(); }
  if (s.t === 'cmd') { st.val = ''; st.tries = 0; st.out = []; }
  if (STEPX[s.t]) STEPX[s.t].init(s, st);
  return st;
}
function initStep(ms) { const n = NODE[ms.id]; ms.st = initSt(n.steps[ms.i]); }
/* which step is on screen right now, and who owns it */
function SC() {
  if (V.sub === 'mission' && V.ms && V.ms.phase === 'step') { const n = NODE[V.ms.id]; return {s:n.steps[V.ms.i], st:V.ms.st, kind:'m'}; }
  if (V.sub === 'boss' && V.b && V.b.stage != null) { const b = BOSS(V.b.id); if (b.steps && V.b.stage < b.steps.length) return {s:b.steps[V.b.stage], st:V.b.st, kind:'b'}; }
  if (V.sub === 'lab' && V.L && V.L.s) return {s:V.L.s, st:V.L.st, kind:'l'};
  return null;
}
function stepHead(n, s) {
  return `${s.ticket ? `<div class="ticket"><div class="th"><span>${s.ticket.num ? 'Ticket #' + esc(s.ticket.num) : 'Email'}</span><span>${esc(s.ticket.frm)}</span></div><div class="ts">${esc(s.ticket.subj)}</div><div>${esc(s.ticket.body)}</div></div>` : ''}
   ${s.say ? dlgLine(s.say) : ''}
   ${s.log ? `<div class="term log sec">${esc(s.log)}</div>` : ''}
   ${s.fig ? `<div class="fig sec">${figSvg(s.fig, s.t === 'label' ? s : null)}</div>` : ''}
   ${s.print ? `<div class="sec" style="max-width:240px;margin-inline:auto">${printSvg(s.print)}</div>` : ''}`;
}
const checkBtn = (label, ready) => `<button class="btn wide sec" data-act="sxcheck" ${ready ? '' : 'disabled'}>${esc(label || 'Check')}</button>`;
function stepBody(s, st) {
  if (STEPX[s.t]) return STEPX[s.t].body(s, st);
  if (s.t === 'choice') return `<div class="q">${esc(s.q)}</div>` + st.order.map((oi, i) => { let cl = 'opt'; if (st.done) { if (oi === s.a) cl += ' ok'; else if (i === st.pick) cl += ' no'; } return `<button class="${cl}" data-act="sans" data-i="${i}" ${st.done ? 'disabled' : ''}>${esc(s.o[oi])}</button>`; }).join('');
  if (s.t === 'multi') return `<div class="q">${esc(s.q)}</div><p class="muted" style="margin:-6px 0 6px;font-size:14px">Select all that apply (${s.a.length}).</p>` + st.order.map((oi, i) => { const on = !!st.sel[oi], right = s.a.includes(oi); let cl = 'opt'; if (st.done) cl += on && right ? ' ok' : on && !right ? ' no' : !on && right ? ' miss' : ''; else if (on) cl += ' sel'; return `<button class="${cl}" data-act="smul" data-oi="${oi}" ${st.done ? 'disabled' : ''} aria-pressed="${on}">${on ? '\u2611 ' : '\u2610 '}${esc(s.o[oi])}</button>`; }).join('') + (st.done ? '' : `<button class="btn wide sec" data-act="scheck">Check</button>`);
  if (s.t === 'order') return `<div class="q">${esc(s.q)}</div>` + st.ord.map((idx, pos) => `<div class="prow ${st.done ? (idx === pos ? 'ok' : 'no') : ''}"><b style="font-family:var(--pix);font-size:24px;width:22px">${pos + 1}</b><span class="l">${esc(s.o[idx])}</span><button class="mv" data-act="smv" data-p="${pos}" data-d="-1" ${pos === 0 || st.done ? 'disabled' : ''} aria-label="Move up">\u2191</button><button class="mv" data-act="smv" data-p="${pos}" data-d="1" ${pos === st.ord.length - 1 || st.done ? 'disabled' : ''} aria-label="Move down">\u2193</button></div>`).join('') + (st.done ? (st.ok ? '' : `<div class="exp"><b>Correct order</b><ol>${s.o.map(x => '<li>' + esc(x) + '</li>').join('')}</ol></div>`) : `<button class="btn wide sec" data-act="scheck">Lock in this order</button>`);
  if (s.t === 'cmd') { const pr = s.prompt || (s.sh === 'linux' ? 'eli@fs01:~$' : 'C:\\Users\\eli>');
    return `<div class="q">${esc(s.q)}</div><div class="term">${st.out.map(o => `<div class="o"><span>${esc(pr)} ${esc(o[0])}</span><br><span class="${o[1] ? 'ok' : 'no'} pre">${esc(o[2])}</span></div>`).join('')}
      ${st.done ? '' : `<form class="ln" id="cmdform"><span>${esc(pr)}</span><input id="cmdin" data-autofocus autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Type a command" value="${esc(st.val)}"></form>`}</div>
      ${st.done ? '' : `<div class="row sec"><button class="btn" data-act="srun">Run</button>${st.tries ? `<button class="btn alt sm" data-act="sreveal">Show the answer</button>` : ''}</div>${st.tries && s.hint ? `<p class="muted" style="font-size:14px">Hint: ${esc(s.hint)}</p>` : ''}`}`; }
  return '';
}
/* explanation shown once a step is answered: verdict, why, and why each wrong option is wrong */
function stepExp(s, st) {
  let extra = '';
  if (s.t === 'choice' && s.no) {
    const wrong = st.order.filter(oi => oi !== s.a && s.no[oi]);
    const picked = st.order[st.pick]; wrong.sort((a, b) => (b === picked) - (a === picked));
    if (wrong.length) extra = `<div class="whyno"><b>Why the others are wrong</b>${wrong.map(oi => `<p><span class="x">${oi === picked ? 'Your pick: ' : ''}${esc(s.o[oi])}.</span> ${esc(s.no[oi])}</p>`).join('')}</div>`;
  }
  if (STEPX[s.t] && STEPX[s.t].exp) extra += STEPX[s.t].exp(s, st);
  return `<div class="exp"><b style="color:${st.ok ? 'var(--good)' : 'var(--bad)'}">${st.ok ? 'Correct.' : st.part ? 'Partly right.' : 'Not quite.'}</b> ${esc(s.why)}${extra}</div>`;
}
function stepAnswerText(s) {
  if (s.t === 'cmd') return s.accept[0];
  if (s.t === 'order' || s.t === 'seq') return s.o.join(' > ');
  if (s.t === 'multi') return s.a.map(i => s.o[i]).join(', ');
  if (s.t === 'choice') return s.o[s.a];
  if (STEPX[s.t] && STEPX[s.t].ans) return STEPX[s.t].ans(s);
  return '';
}
/* a step was finished: route the result to the mission, boss or lab that owns it */
function finishStep(c, ok, el, score) {
  c.st.done = true; c.st.ok = ok; stopRapid();
  if (score != null && !ok && score > 0) c.st.part = true;
  if (c.kind === 'm') return stepResult(ok, el);
  if (c.kind === 'b') return bossStage(ok, el);
  if (c.kind === 'l') return labStep(score != null ? score : (ok ? 1 : 0));
}
function stepMistake(c) {
  if (c.kind === 'm') V.ms.mist++;
  if (c.kind === 'b') { V.b.hearts--; V.b.streak = 0; }
}
function sAnswer(i, el) {
  const c = SC(); if (!c || c.st.done || c.s.t !== 'choice') return;
  c.st.pick = i; finishStep(c, c.st.order[i] === c.s.a, el);
}
function stepResult(ok, el) {
  const ms = V.ms; const r = el ? el.getBoundingClientRect() : {left:innerWidth / 2, top:innerHeight / 2, width:0};
  if (ok) { ms.xp += 10; addXP(10, r.left + r.width / 2, r.top); SFX.ok(); buzz(10); } else { ms.mist++; SFX.no(); buzz([25, 30, 25]); }
  save(); render();
}
function sCheck() {
  const c = SC(); if (!c || c.st.done) return; const s = c.s, st = c.st;
  let ok = false;
  if (s.t === 'multi') { const sel = Object.keys(st.sel).filter(k => st.sel[k]).map(Number); if (!sel.length) { toast('Pick at least one'); return; } ok = sel.length === s.a.length && sel.every(x => s.a.includes(x)); }
  if (s.t === 'order') ok = st.ord.every((v, i) => v === i);
  finishStep(c, ok, $('[data-act="scheck"]'));
}
function sxCheck() {
  const c = SC(); if (!c || c.st.done || !STEPX[c.s.t]) return;
  const sc = STEPX[c.s.t].score(c.s, c.st); if (sc == null) return;
  finishStep(c, sc >= 1, $('[data-act="sxcheck"]'), sc);
}
function sRun() {
  const c = SC(); if (!c || c.st.done) return; const s = c.s, st = c.st;
  const inp = $('#cmdin'); const v = (inp ? inp.value : st.val).trim(); if (!v) return;
  const ok = s.accept.some(a => norm(a) === norm(v));
  if (ok) { st.out.push([v, true, s.out || 'OK. Command accepted.']);
    if (st.tries) { st.done = true; st.ok = c.kind === 'm'; if (c.kind === 'l') return labStep(0.5); SFX.ok(); save(); render(); return; }
    finishStep(c, true, inp); return; }
  st.tries++; if (st.tries === 1) stepMistake(c);
  const w = v.split(' ')[0];
  st.out.push([v, false, s.sh === 'linux' ? (s.accept.some(a => a.split(' ')[0] === w) ? 'Close, but not quite. Check the switches and arguments.' : w + ': command not found') : (s.accept.some(a => a.split(' ')[0].toLowerCase() === w.toLowerCase()) ? 'Close, but not quite. Check the switches and path.' : `'${w}' is not recognized as an internal or external command.`)]);
  st.val = ''; SFX.no(); buzz(25); render();
}
function sReveal() { const c = SC(); if (!c) return; const s = c.s, st = c.st; st.out.push([s.accept[0], true, (s.out ? s.out + '\n' : '') + '(Answer shown.)']); st.done = true; st.ok = false; if (c.kind === 'l') return labStep(0); save(); render(); }

/* ---------- visuals: connector icons, diagrams, printouts ---------- */
const ICONS = {
  rj45:'<rect x="8" y="10" width="32" height="26" rx="2" fill="#d8d8d8" stroke="#555" stroke-width="2"/><rect x="18" y="32" width="12" height="8" fill="#d8d8d8" stroke="#555" stroke-width="2"/>' + [0,1,2,3,4,5,6,7].map(i => `<rect x="${11 + i * 3.4}" y="12" width="2" height="9" fill="#c9a227"/>`).join(''),
  rj11:'<rect x="13" y="12" width="22" height="22" rx="2" fill="#d8d8d8" stroke="#555" stroke-width="2"/><rect x="20" y="31" width="8" height="7" fill="#d8d8d8" stroke="#555" stroke-width="2"/>' + [0,1,2,3].map(i => `<rect x="${17.5 + i * 3.6}" y="14" width="2" height="8" fill="#c9a227"/>`).join(''),
  lc:'<rect x="6" y="14" width="16" height="20" rx="2" fill="#7fd8ff" stroke="#24617a" stroke-width="2"/><rect x="26" y="14" width="16" height="20" rx="2" fill="#7fd8ff" stroke="#24617a" stroke-width="2"/><circle cx="14" cy="24" r="3" fill="#fff"/><circle cx="34" cy="24" r="3" fill="#fff"/><path d="M10 14 l4 -6 l4 6M30 14 l4 -6 l4 6" stroke="#24617a" stroke-width="2" fill="none"/>',
  sc:'<rect x="12" y="10" width="24" height="28" rx="1" fill="#5aa0ff" stroke="#1d3f7a" stroke-width="2"/><rect x="18" y="16" width="12" height="16" fill="#e8f0ff"/><circle cx="24" cy="24" r="3" fill="#1d3f7a"/>',
  st:'<circle cx="24" cy="24" r="15" fill="#c9c9c9" stroke="#555" stroke-width="2"/><circle cx="24" cy="24" r="7" fill="#eee" stroke="#555" stroke-width="2"/><circle cx="24" cy="24" r="2.5" fill="#555"/><rect x="36" y="21" width="8" height="6" fill="#555"/>',
  ftype:'<path d="M14 8h20v8h4v4h-4v8h4v4h-4v8H14v-8h-4v-4h4v-8h-4v-4h4z" fill="#d4b14a" stroke="#6e5a1a" stroke-width="2"/><circle cx="24" cy="24" r="5" fill="#fff6d0" stroke="#6e5a1a" stroke-width="1.5"/><circle cx="24" cy="24" r="1.3" fill="#333"/>',
  db9:'<path d="M5 14h38l-5 20H10z" fill="#c9c9c9" stroke="#555" stroke-width="2"/>' + [0,1,2,3,4].map(i => `<circle cx="${12 + i * 6}" cy="20" r="1.8" fill="#333"/>`).join('') + [0,1,2,3].map(i => `<circle cx="${15 + i * 6}" cy="28" r="1.8" fill="#333"/>`).join(''),
  vga:'<path d="M4 13h40l-5 22H9z" fill="#4a6cd4" stroke="#1d2f7a" stroke-width="2"/>' + [0,1,2,3,4].map(i => `<circle cx="${12 + i * 6}" cy="19" r="1.5" fill="#fff"/>`).join('') + [0,1,2,3,4].map(i => `<circle cx="${13 + i * 5.5}" cy="24" r="1.5" fill="#fff"/>`).join('') + [0,1,2,3,4].map(i => `<circle cx="${14 + i * 5}" cy="29" r="1.5" fill="#fff"/>`).join(''),
  dvi:'<rect x="4" y="15" width="40" height="18" rx="2" fill="#f2f2f2" stroke="#555" stroke-width="2"/>' + [0,1,2,3,4,5,6,7].map(i => [0,1,2].map(j => `<rect x="${7 + i * 3.4}" y="${18 + j * 4.2}" width="2" height="2.4" fill="#333"/>`).join('')).join('') + '<rect x="35" y="22" width="6" height="2" fill="#333"/>',
  hdmi:'<path d="M5 16h38v8l-5 6H10l-5-6z" fill="#1c1c1c" stroke="#777" stroke-width="2"/><rect x="10" y="19" width="28" height="4" fill="#c9a227"/>',
  dp:'<path d="M5 16h38v14H11l-6-6z" fill="#1c1c1c" stroke="#777" stroke-width="2"/><rect x="11" y="20" width="27" height="4" fill="#c9a227"/>',
  usbc:'<rect x="6" y="17" width="36" height="14" rx="7" fill="#9a9a9a" stroke="#444" stroke-width="2"/><rect x="12" y="22" width="24" height="4" rx="2" fill="#333"/>',
  usba:'<rect x="6" y="14" width="36" height="20" rx="1" fill="#bdbdbd" stroke="#444" stroke-width="2"/><rect x="10" y="18" width="28" height="7" fill="#2c5fd4"/>',
  usbb:'<path d="M12 10h24v20l-5 6H17l-5-6z" fill="#bdbdbd" stroke="#444" stroke-width="2"/><rect x="18" y="16" width="12" height="12" fill="#2c5fd4"/>',
  microusb:'<path d="M8 18h32l-4 12H12z" fill="#9a9a9a" stroke="#444" stroke-width="2"/><rect x="14" y="21" width="20" height="3" fill="#333"/>',
  miniusb:'<path d="M9 16h30v10l-4 6H13l-4-6z" fill="#9a9a9a" stroke="#444" stroke-width="2"/><rect x="14" y="20" width="20" height="4" fill="#333"/>',
  lightning:'<rect x="15" y="8" width="18" height="12" rx="2" fill="#f2f2f2" stroke="#777" stroke-width="2"/><rect x="18" y="20" width="12" height="20" rx="3" fill="#cfcfcf" stroke="#777" stroke-width="2"/>' + [0,1,2,3].map(i => `<rect x="20.5" y="${23 + i * 4}" width="7" height="2" fill="#c9a227"/>`).join(''),
  molex:'<rect x="6" y="14" width="36" height="20" rx="3" fill="#f2f2f2" stroke="#777" stroke-width="2"/>' + [0,1,2,3].map(i => `<circle cx="${12 + i * 8}" cy="24" r="3" fill="#333"/>`).join('') + '<path d="M6 14l4-4h28l4 4" fill="none" stroke="#777" stroke-width="2"/>',
  satapower:'<path d="M3 18h42v12H9l-3-3H3z" fill="#1c1c1c" stroke="#777" stroke-width="2"/><rect x="10" y="22" width="33" height="3" fill="#c9a227"/>',
  satadata:'<path d="M10 18h28v12H16l-3-3h-3z" fill="#e0482f" stroke="#7a1d12" stroke-width="2"/><rect x="16" y="22" width="20" height="3" fill="#c9a227"/>',
  esata:'<path d="M10 17h28v14H10z" fill="#1c1c1c" stroke="#777" stroke-width="2"/><rect x="14" y="21" width="20" height="5" fill="#c9a227"/><rect x="12" y="19" width="24" height="2" fill="#777"/>',
  tb:'<rect x="6" y="17" width="36" height="14" rx="7" fill="#9a9a9a" stroke="#444" stroke-width="2"/><rect x="12" y="22" width="24" height="4" rx="2" fill="#333"/><path d="M26 6l-5 8h4l-3 6 7-9h-4l3-5z" fill="#ffb000"/>',
  pcie16:'<rect x="2" y="20" width="44" height="8" rx="1" fill="#1c1c1c" stroke="#777" stroke-width="1.5"/><rect x="11" y="20" width="2" height="8" fill="#777"/>',
  atx24:'<rect x="4" y="12" width="40" height="24" rx="2" fill="#f2f2f2" stroke="#777" stroke-width="2"/>' + [0,1,2,3,4,5,6,7,8,9,10,11].map(i => [0,1].map(j => `<rect x="${6 + i * 3.1}" y="${16 + j * 9}" width="2.4" height="6" fill="#333"/>`).join('')).join(''),
  eps8:'<rect x="11" y="12" width="26" height="24" rx="2" fill="#f2f2f2" stroke="#777" stroke-width="2"/>' + [0,1,2,3].map(i => [0,1].map(j => `<rect x="${14 + i * 5.6}" y="${16 + j * 9}" width="4" height="6" fill="#333"/>`).join('')).join(''),
  m2:'<rect x="3" y="17" width="42" height="14" rx="1" fill="#2e7d32" stroke="#1b4d1e" stroke-width="2"/><rect x="8" y="20" width="10" height="8" fill="#222"/><rect x="21" y="20" width="10" height="8" fill="#222"/><circle cx="41" cy="24" r="2" fill="#ccc"/>',
};
const iconSvg = k => ICONS[k] ? `<svg class="ico" viewBox="0 0 48 48" aria-hidden="true">${ICONS[k]}</svg>` : '';
function figSvg(key, step) {
  const f = typeof key === 'string' ? (P.FIGS || {})[key] : key; if (!f) return '';
  const pr = (e) => { const t = e[0];
    if (t === 'r') return `<rect x="${e[1]}" y="${e[2]}" width="${e[3]}" height="${e[4]}" rx="${e[7] || 2}" fill="${e[5] || 'none'}" stroke="${e[6] || 'none'}" stroke-width="1.5"/>`;
    if (t === 'c') return `<circle cx="${e[1]}" cy="${e[2]}" r="${e[3]}" fill="${e[4] || 'none'}" stroke="${e[5] || 'none'}" stroke-width="1.5"/>`;
    if (t === 'l') return `<line x1="${e[1]}" y1="${e[2]}" x2="${e[3]}" y2="${e[4]}" stroke="${e[5] || '#888'}" stroke-width="${e[6] || 2}" stroke-linecap="round"/>`;
    if (t === 'p') return `<path d="${e[1]}" fill="${e[2] || 'none'}" stroke="${e[3] || 'none'}" stroke-width="${e[4] || 1.5}"/>`;
    if (t === 't') return `<text x="${e[1]}" y="${e[2]}" font-size="${e[4] || 9}" fill="${e[5] || '#ddd'}" text-anchor="${e[6] || 'middle'}" font-family="IBM Plex Sans,sans-serif">${esc(e[3])}</text>`;
    return ''; };
  let spots = '';
  if (step && step.spots) spots = step.spots.map((sp, i) => { const st = SC() && SC().st, on = st && st.cur === i, val = st && st.asg[i] != null;
    const res = st && st.done ? (st.asg[i] === i ? 'ok' : 'no') : '';
    return `<g class="spot ${on ? 'on' : ''} ${val ? 'set' : ''} ${res}" data-act="lbspot" data-i="${i}" role="button" aria-label="Spot ${i + 1}"><circle cx="${sp.x}" cy="${sp.y}" r="9"/><text x="${sp.x}" y="${sp.y + 4}" text-anchor="middle" font-size="11" font-weight="700">${i + 1}</text></g>`; }).join('');
  return `<svg class="figsvg" viewBox="0 0 ${f.w} ${f.h}" role="img" aria-label="${esc(f.alt || 'Diagram')}">${(f.els || []).map(pr).join('')}${spots}</svg>`;
}
/* stylized printouts for the print-defect inspector */
function printSvg(kind, small) {
  const lines = [0,1,2,3,4,5,6,7,8].map(i => `<rect x="12" y="${22 + i * 11}" width="${i % 3 === 2 ? 46 : 66}" height="4" rx="1" fill="#222"/>`).join('');
  const head = '<rect x="12" y="8" width="40" height="7" rx="1" fill="#222"/>';
  let body = head + lines, extra = '', fx = '';
  if (kind === 'smear') { fx = 'filter="url(#sm)"'; extra = '<path d="M30 30 q20 30 40 70" stroke="#999" stroke-width="10" opacity=".45" fill="none"/>'; }
  if (kind === 'vline') extra = '<rect x="44" y="4" width="3" height="112" fill="#111"/>';
  if (kind === 'wline') extra = '<rect x="38" y="4" width="4" height="112" fill="#fff"/>';
  if (kind === 'ghost') extra = '<g opacity=".25" transform="translate(4,44)">' + head + [0,1,2,3].map(i => `<rect x="12" y="${22 + i * 11}" width="66" height="4" rx="1" fill="#222"/>`).join('') + '</g>';
  if (kind === 'blank') body = '';
  if (kind === 'faded') body = `<g opacity=".28">${head + lines}</g>`;
  if (kind === 'garbled') body = [0,1,2,3,4,5,6,7].map(i => `<text x="10" y="${16 + i * 13}" font-size="10" font-family="monospace" fill="#222">${['@#&amp;%$!*^?~', '%%^@!#&amp;*()', 'ÿþ@#$ %&amp;!!', '#@!$%^&amp;*@#', '&lt;&lt;@@%%##!!', '*&amp;^%$#@!~`', '@!#*?%^&amp;$@!', 'ÿÿ#$%@!&amp;&amp;*'][i]}</text>`).join('');
  if (kind === 'banding') extra = [30, 52, 74, 96].map(y => `<rect x="4" y="${y}" width="82" height="3" fill="#fff"/>`).join('');
  if (kind === 'creased') extra = '<path d="M6 40 L84 70" stroke="#bbb" stroke-width="3"/><path d="M6 43 L84 73" stroke="#888" stroke-width="1"/>';
  if (kind === 'speckle') extra = Array.from({length:40}, (_, i) => `<circle cx="${(i * 37) % 84 + 3}" cy="${(i * 53) % 112 + 4}" r="1.1" fill="#333"/>`).join('');
  return `<svg class="printsvg ${small ? 'sm' : ''}" viewBox="0 0 90 120" role="img" aria-label="Printed page"><defs><filter id="sm"><feGaussianBlur stdDeviation="1.4"/></filter></defs><rect x="1" y="1" width="88" height="118" rx="2" fill="#fbf7ee" stroke="#b9ad92" stroke-width="2"/><g ${fx}>${body}</g>${extra}</svg>`;
}

/* ---------- new step types ---------- */
const STEPX = {
  /* Connector & port matcher: pairs [[left, right, why?]]; left can be {i:'rj45', t:'RJ45'} or {pr:'ghost'} */
  match:{
    init:(s, st) => { st.right = shuffle(s.pairs.map((_, i) => i)); st.left = s.fixLeft ? s.pairs.map((_, i) => i) : shuffle(s.pairs.map((_, i) => i)); st.asg = {}; st.cur = null; },
    leftHtml:(L, hide) => typeof L === 'object' ? `${L.i ? iconSvg(L.i) : ''}${L.pr ? printSvg(L.pr, true) : ''}${L.t && !hide ? `<span>${esc(L.t)}</span>` : ''}` : `<span>${esc(L)}</span>`,
    body:(s, st) => {
      const used = {}; Object.keys(st.asg).forEach(l => used[st.asg[l]] = +l);
      const all = Object.keys(st.asg).length === s.pairs.length;
      const L = st.left.map(li => { const r = st.asg[li], res = st.done ? (r === li ? 'ok' : 'no') : '';
        return `<button class="mtile left ${st.cur === li ? 'sel' : ''} ${r != null ? 'set' : ''} ${res}" data-act="mxl" data-i="${li}" ${st.done ? 'disabled' : ''}>${STEPX.match.leftHtml(s.pairs[li][0], s.hideNames)}${r != null ? `<em class="chip">${st.right.indexOf(r) + 1}</em>` : ''}</button>`; }).join('');
      const R = st.right.map((ri, k) => { const by = used[ri];
        return `<button class="mtile right ${by != null ? 'set' : ''}" data-act="mxr" data-i="${ri}" ${st.done || st.cur == null ? 'disabled' : ''}><em class="chip">${k + 1}</em><span>${esc(s.pairs[ri][1])}</span></button>`; }).join('');
      return `<div class="q">${esc(s.q)}</div><p class="muted hint2">${st.done ? 'Green is right. Red rows show the correct match below.' : st.cur == null ? 'Tap an item on the left, then its match on the right.' : 'Now tap its match on the right.'}</p>
        <div class="mcols"><div class="mcol">${L}</div><div class="mcol">${R}</div></div>
        ${st.done ? '' : `<div class="row sec"><button class="btn alt sm" data-act="mxreset" ${Object.keys(st.asg).length ? '' : 'disabled'}>Clear all</button></div>${checkBtn('Check matches', all)}`}`;
    },
    score:(s, st) => { if (Object.keys(st.asg).length < s.pairs.length) { toast('Match every item first'); return null; } return s.pairs.filter((_, i) => st.asg[i] === i).length / s.pairs.length; },
    exp:(s, st) => { const bad = s.pairs.map((p, i) => [p, i]).filter(x => st.asg[x[1]] !== x[1]); if (!bad.length) return '';
      return `<div class="whyno"><b>Fix these</b>${bad.map(([p, i]) => `<p><span class="x">${esc(typeof p[0] === 'object' ? (p[0].t || p[0].pr || '') : p[0])}</span> goes with <b>${esc(p[1])}</b>${st.asg[i] != null ? `, not ${esc(s.pairs[st.asg[i]][1])}` : ''}.${p[2] ? ' ' + esc(p[2]) : ''}</p>`).join('')}</div>`; },
    ans:s => s.pairs.map(p => (typeof p[0] === 'object' ? p[0].t : p[0]) + ' = ' + p[1]).join('; '),
  },
  /* Sequence builder: o in the correct order; tap to place, tap a placed card to take it back */
  seq:{
    init:(s, st) => { st.pool = shuffle(s.o.map((_, i) => i)); if (st.pool.every((v, i) => v === i)) st.pool.reverse(); st.seq = []; },
    body:(s, st) => {
      const placed = st.seq.map((idx, pos) => `<button class="sq placed ${st.done ? (idx === pos ? 'ok' : 'no') : ''}" data-act="sqout" data-p="${pos}" ${st.done ? 'disabled' : ''}><b>${pos + 1}</b><span>${esc(s.o[idx])}</span>${st.done ? '' : '<i aria-hidden="true">\u00d7</i>'}</button>`).join('');
      const pool = st.pool.filter(i => !st.seq.includes(i)).map(i => `<button class="sq" data-act="sqin" data-i="${i}" ${st.done ? 'disabled' : ''}><span>${esc(s.o[i])}</span></button>`).join('');
      return `<div class="q">${esc(s.q)}</div>
        <div class="sqbox"><div class="sqlab">Your order${st.seq.length ? '' : ': tap the cards below, first step first'}</div>${placed || '<div class="sqempty">Nothing placed yet</div>'}</div>
        ${st.done ? (st.ok ? '' : `<div class="exp"><b>Correct order</b><ol>${s.o.map(x => '<li>' + esc(x) + '</li>').join('')}</ol></div>`) : `<div class="sqpool">${pool}</div>
        <div class="row sec"><button class="btn alt sm" data-act="sqreset" ${st.seq.length ? '' : 'disabled'}>Reset</button></div>${checkBtn('Lock in this order', st.seq.length === s.o.length)}`}`;
    },
    score:(s, st) => { if (st.seq.length < s.o.length) { toast('Place every card first'); return null; } return st.seq.filter((v, i) => v === i).length / s.o.length; },
  },
  /* Hotspot labeler: fig + spots [{x, y, a}] (+ extra decoy labels) */
  label:{
    init:(s, st) => { st.asg = {}; st.cur = 0; st.chips = shuffle(s.spots.map((_, i) => i).concat((s.extra || []).map((_, k) => 'x' + k))); },
    chipText:(s, c) => typeof c === 'string' ? s.extra[+c.slice(1)] : s.spots[c].a,
    body:(s, st) => {
      const all = s.spots.every((_, i) => st.asg[i] != null);
      const rows = s.spots.map((sp, i) => { const v = st.asg[i], res = st.done ? (v === i ? 'ok' : 'no') : '';
        return `<button class="lbrow ${st.cur === i && !st.done ? 'sel' : ''} ${res}" data-act="lbspot" data-i="${i}" ${st.done ? 'disabled' : ''}><b>${i + 1}</b><span>${v != null ? esc(STEPX.label.chipText(s, v)) : '<span class="muted">Tap, then pick a label</span>'}</span>${st.done && v !== i ? `<small>\u2192 ${esc(sp.a)}</small>` : ''}</button>`; }).join('');
      const usedSet = new Set(Object.values(st.asg).map(String));
      const chips = st.chips.map(c => `<button class="lbchip ${usedSet.has(String(c)) ? 'used' : ''}" data-act="lbchip" data-c="${c}" ${st.done ? 'disabled' : ''}>${esc(STEPX.label.chipText(s, c))}</button>`).join('');
      return `<div class="q">${esc(s.q)}</div><div class="lbrows">${rows}</div>${st.done ? '' : `<p class="muted hint2">Labels for spot ${st.cur + 1}:</p><div class="lbchips">${chips}</div>${checkBtn('Check labels', all)}`}`;
    },
    score:(s, st) => { if (!s.spots.every((_, i) => st.asg[i] != null)) { toast('Label every spot first'); return null; } return s.spots.filter((_, i) => st.asg[i] === i).length / s.spots.length; },
    ans:s => s.spots.map((sp, i) => (i + 1) + ' = ' + sp.a).join('; '),
  },
  /* Workbench spec picker / cable picker / router panel: slots [{l, o:[...], a, no:{i:why}}], ui:'bench'|'router' */
  pick:{
    init:(s, st) => { st.ord = s.slots.map(sl => shuffle(sl.o.map((_, i) => i))); st.sel = s.slots.map(() => null); },
    body:(s, st) => {
      const all = st.sel.every(v => v != null), rt = s.ui === 'router';
      const slots = s.slots.map((sl, k) => { const res = st.done ? (st.sel[k] === sl.a ? 'ok' : 'no') : '';
        return `<div class="slot ${res}"><div class="sll">${esc(sl.l)}</div><div class="slo">${st.ord[k].map(oi => { let cl = 'so'; if (st.sel[k] === oi) cl += ' on'; if (st.done && oi === sl.a) cl += ' right'; return `<button class="${cl}" data-act="pkopt" data-k="${k}" data-oi="${oi}" ${st.done ? 'disabled' : ''} aria-pressed="${st.sel[k] === oi}">${esc(sl.o[oi])}</button>`; }).join('')}</div></div>`; }).join('');
      return `<div class="q">${esc(s.q)}</div>${s.need ? `<div class="need"><b>${rt ? 'Requirements' : 'Ticket needs'}</b><ul>${s.need.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="${rt ? 'router' : 'bench'}">${rt ? `<div class="rbar"><span>\u25cf</span> ${esc(s.title || 'Router admin \u2014 192.168.1.1')}</div>` : `<div class="bbar">${esc(s.title || 'Workbench')}</div>`}${slots}</div>
        ${st.done ? '' : checkBtn(rt ? 'Save settings' : 'Build it', all)}`;
    },
    score:(s, st) => { if (st.sel.some(v => v == null)) { toast('Pick one option in every row'); return null; } return s.slots.filter((sl, k) => st.sel[k] === sl.a).length / s.slots.length; },
    exp:(s, st) => { const bad = s.slots.map((sl, k) => [sl, k]).filter(x => st.sel[x[1]] !== x[0].a); if (!bad.length) return '';
      return `<div class="whyno"><b>Fix these</b>${bad.map(([sl, k]) => `<p><span class="x">${esc(sl.l)}:</span> ${esc(sl.o[sl.a])}, not ${esc(sl.o[st.sel[k]])}.${sl.no && sl.no[st.sel[k]] ? ' ' + esc(sl.no[st.sel[k]]) : ''}</p>`).join('')}</div>`; },
    ans:s => s.slots.map(sl => sl.l + ': ' + sl.o[sl.a]).join('; '),
  },
  /* CLI & network output reader: lines[], a = index of the line that shows the problem */
  tapline:{
    init:(s, st) => { st.pick = null; },
    body:(s, st) => `<div class="q">${esc(s.q)}</div><p class="muted hint2">${st.done ? '' : 'Tap the line that gives the problem away.'}</p>
      <div class="term tl">${s.lines.map((ln, i) => { let cl = 'tln'; if (st.pick === i) cl += ' sel'; if (st.done && i === s.a) cl += ' ok'; else if (st.done && i === st.pick) cl += ' no'; return `<button class="${cl}" data-act="tlpick" data-i="${i}" ${st.done || !ln.trim() ? 'disabled' : ''}>${esc(ln) || '&nbsp;'}</button>`; }).join('')}</div>
      ${st.done ? '' : checkBtn('That one', st.pick != null)}`,
    score:(s, st) => { if (st.pick == null) { toast('Tap a line first'); return null; } return st.pick === s.a ? 1 : 0; },
    exp:(s, st) => st.pick !== s.a && s.no && s.no[st.pick] ? `<div class="whyno"><p><span class="x">The line you picked:</span> ${esc(s.no[st.pick])}</p></div>` : '',
    ans:s => s.lines[s.a],
  },
  /* Rapid triage: items [{q, o, a}], secs; need = fraction to pass (default 0.8) */
  rapid:{
    init:(s, st) => { st.items = s.items.map(it => ({ord:shuffle(it.o.map((_, i) => i)), pick:null})); st.i = 0; st.left = s.secs || 45; st.go = false; },
    body:(s, st) => {
      if (st.done) return `<div class="q">${esc(s.q)}</div><div class="rres">${s.items.map((it, k) => { const r = st.items[k], ok = r.pick != null && r.ord[r.pick] === it.a; return `<div class="rr ${ok ? 'ok' : 'no'}"><b>${ok ? '\u2713' : '\u2717'}</b> <span>${esc(it.q)}</span> <em>${esc(it.o[it.a])}</em>${!ok && r.pick != null ? ` <small>(you: ${esc(it.o[r.ord[r.pick]])})</small>` : !ok ? ' <small>(no answer)</small>' : ''}</div>`; }).join('')}</div>`;
      if (!st.go) return `<div class="q">${esc(s.q)}</div><p class="muted">${s.items.length} quick calls, ${st.left} seconds. You need ${Math.ceil((s.need || .8) * s.items.length)} right.</p><button class="btn wide sec" data-act="rpgo" data-autofocus>Start the clock</button>`;
      const it = s.items[st.i], r = st.items[st.i];
      return `<div class="row" style="justify-content:space-between"><b>${st.i + 1} / ${s.items.length}</b><span class="combo" id="rpt">${st.left}s</span></div><div class="hp" style="margin:6px 0 10px"><i id="rpb" style="width:${st.left / (s.secs || 45) * 100}%;background:var(--acc);transition:none"></i></div>
        <div class="q" style="font-size:22px">${esc(it.q)}</div><div class="rgrid">${r.ord.map((oi, k) => `<button class="opt" data-act="rpans" data-i="${k}">${esc(it.o[oi])}</button>`).join('')}</div>`;
    },
    score:(s, st) => { const right = s.items.filter((it, k) => st.items[k].pick != null && st.items[k].ord[st.items[k].pick] === it.a).length / s.items.length; return right >= (s.need || .8) ? 1 : right; },
    exp:(s, st) => { const n = s.items.filter((it, k) => st.items[k].pick != null && st.items[k].ord[st.items[k].pick] === it.a).length; return `<p class="muted" style="margin:8px 0 0">${n} of ${s.items.length} right${st.timeout ? ', time ran out' : ''}.</p>`; },
    ans:s => s.items.map(it => it.q + ' = ' + it.o[it.a]).join('; '),
  },
};
let RAPID = null;
function stopRapid() { if (RAPID) { clearInterval(RAPID); RAPID = null; } }
function startRapid() {
  stopRapid(); const c0 = SC(); if (!c0) return; const st0 = c0.st;
  RAPID = setInterval(() => { const c = SC(); if (!c || c.st !== st0 || c.st.done) return stopRapid();
    st0.left = Math.max(0, st0.left - 1); const el = $('#rpt'), b = $('#rpb'); if (el) el.textContent = st0.left + 's'; if (b) b.style.width = (st0.left / (c.s.secs || 45) * 100) + '%';
    if (st0.left <= 0) { st0.timeout = 1; const sc = STEPX.rapid.score(c.s, st0); finishStep(c, sc >= 1, null, sc); } }, 1000);
}
function rapidAns(k) {
  const c = SC(); if (!c || c.st.done) return; const st = c.st, it = c.s.items[st.i], r = st.items[st.i]; if (r.pick != null) return;
  r.pick = k; const ok = r.ord[k] === it.a; if (ok) { SFX.blip(); buzz(6); } else { SFX.no(); buzz(20); }
  const btns = document.querySelectorAll('[data-act="rpans"]'); btns.forEach((b, j) => { b.disabled = true; if (r.ord[j] === it.a) b.classList.add('ok'); else if (j === k) b.classList.add('no'); });
  setTimeout(() => { const c2 = SC(); if (!c2 || c2.st !== st || st.done) return; st.i++; if (st.i >= c.s.items.length) { const sc = STEPX.rapid.score(c.s, st); finishStep(c2, sc >= 1, null, sc); } else render(); }, ok ? 280 : 900);
}
VIEWS['base:mission'] = () => {
  const ms = V.ms, n = NODE[ms.id], a = actOf(n);
  const head = `<div class="row" style="justify-content:space-between">${backBtn('Leave mission', 'storyhome')}<span class="muted" style="font-size:14px">Act ${a.n}: ${esc(a.title)}</span></div>`;
  const tot = (n.steps || []).length + (ms.checks.length || 3);
  const shead = (k, lab) => `<div class="sthead"><button class="xb" data-act="storyhome" aria-label="Leave mission">\u2715</button><div style="flex:1">${bar(k / tot)}</div><span class="muted">${lab}</span></div>`;
  if (ms.phase === 'brief') {
    const lines = n.brief.slice(0, ms.li), all = ms.li >= n.brief.length;
    return `${head}<h1 class="ttl">${esc(n.kind === 'b' ? n.name : n.title)}</h1>
     ${n.kind === 'm' && ms.li === 1 ? `<div class="row" style="margin-top:8px;gap:6px">${n.obj.map(objTag).join('')}</div>` : ''}
     ${n.kind === 'b' ? `<div class="row sec" style="justify-content:center">${sprite(n.boss, 'sprite')}</div>` : ''}
     <div class="sec">${lines.map(dlgLine).join('')}</div>
     <div class="row sec">${all ? `<button class="btn wide" data-act="${n.kind === 'b' ? 'sboss' : 'sstart'}" data-autofocus>${n.kind === 'b' ? 'Fight ' + esc(n.name) : 'Start the mission'}</button>` : `<button class="btn" data-act="snextline" data-autofocus>Next</button><button class="btn alt sm" data-act="sskip">Skip</button>`}</div>`;
  }
  if (ms.phase === 'step') {
    const s = n.steps[ms.i], st = ms.st;
    return `${shead(ms.i, (ms.i + 1) + ' of ' + n.steps.length)}<div class="eyebrow">${esc(n.title)}</div>
     <div class="pan stp">${stepHead(n, s)}${stepBody(s, st)}
     ${st.done ? `${stepExp(s, st)}
       <div class="row" style="margin-top:12px"><button class="btn" data-act="snext" data-autofocus>Continue</button>${AI ? `<button class="btn alt sm" data-act="ai" data-k="step" data-id="${esc(ms.id + '|' + ms.i)}">Explain more</button>` : ''}</div>` : ''}</div>`;
  }
  if (ms.phase === 'check') {
    const q = Q[ms.checks[ms.ci]], cst = ms.cst;
    return `${shead(n.steps.length + ms.ci, 'Check ' + (ms.ci + 1) + ' of ' + ms.checks.length)}<div class="eyebrow">Field check</div>
     <div class="pan stp">${dlgLine(['Dee', ms.ci === 0 ? 'Quick check before you clock out. Exam-style, no story.' : ms.ci === 1 ? 'Next one.' : 'Last one.'])}${objTag(q.ob)}${qBlock(q, cst.order, cst.pick, {next:`<button class="btn sm" data-act="cnext" data-autofocus>${ms.ci + 1 < ms.checks.length ? 'Next' : 'Finish shift'}</button>`})}</div>`;
  }
  // debrief
  const res = ms.res;
  return `${head}<div class="pan" style="text-align:center"><div class="act muted" style="font-family:var(--pix);font-size:22px">Shift complete</div><h1 class="ttl">${esc(n.title)}</h1>
     <div class="stars sec" aria-label="${res.stars} of 3 stars">${starStr(res.stars)}</div>
     <p class="sub" style="margin-inline:auto">${res.mist ? res.mist + ' mistake' + (res.mist === 1 ? '' : 's') : 'No mistakes'}. +${res.xp} XP.</p></div>
   <div class="sec">${n.debrief.map(dlgLine).join('')}</div>
   ${storyEnd(n)}`;
};
function storyEnd(n) {
  const nx = ORDER[n.idx + 1];
  const objs = n.kind === 'm' ? n.obj : [];
  return `<div class="row sec">${nx ? `<button class="btn" data-act="mission" data-id="${nx.id}">${nx.kind === 'b' ? 'Next: boss fight' : 'Next mission'}</button>` : `<button class="btn" data-act="storymap">Story map</button>`}
    ${objs.length ? `<button class="btn alt" data-act="deck" data-k="objs:${objs.join(',')}">Study this mission\u2019s cards</button>` : ''}<button class="btn alt" data-act="storyhome">Back to story</button></div>
    ${!nx && P.meta.next ? nextPanel(P.meta.next) : ''}`;
}
function nextPanel(x) {
  const col = x.color || 'var(--acc)';
  return `<div class="pan sec" style="text-align:center;border-color:${col}"><h3 style="color:${col}">${esc(x.title)}</h3><p class="muted" style="margin:6px 0 0">${esc(x.text)}</p>${x.campaign && CAMPS && CAMPS.list.some(c => c.id === x.campaign) ? `<button class="btn sec" data-act="camp" data-id="${esc(x.campaign)}">${esc(x.btn || 'Continue')}</button>` : ''}</div>`;
}
function sNext() {
  const ms = V.ms, n = NODE[ms.id];
  ms.i++;
  if (ms.i < n.steps.length) { initStep(ms); render(); window.scrollTo(0, 0); return; }
  ms.checks = questionPool(q => n.obj.includes(q.ob) && !q.gen, 3);
  if (ms.checks.length) { ms.phase = 'check'; ms.ci = 0; ms.cst = {order:shuffle(Q[ms.checks[0]].o.map((_, i) => i)), pick:null}; }
  else finishMission();
  render(); window.scrollTo(0, 0);
}
function cAnswer(i, el) {
  const ms = V.ms, q = Q[ms.checks[ms.ci]], cst = ms.cst; if (cst.pick != null) return;
  cst.pick = i; const ok = cst.order[i] === q.a; recordQ(q.id, ok);
  const r = el ? el.getBoundingClientRect() : {left:innerWidth / 2, top:innerHeight / 2, width:0};
  if (ok) { ms.xp += 5; addXP(5, r.left + r.width / 2, r.top); SFX.ok(); } else { ms.mist++; SFX.no(); }
  save(); render();
}
function cNext() {
  const ms = V.ms; ms.ci++;
  if (ms.ci < ms.checks.length) { ms.cst = {order:shuffle(Q[ms.checks[ms.ci]].o.map((_, i) => i)), pick:null}; render(); window.scrollTo(0, 0); return; }
  finishMission(); render(); window.scrollTo(0, 0);
}
function finishMission() {
  const ms = V.ms, n = NODE[ms.id];
  const stars = ms.mist === 0 ? 3 : ms.mist <= 2 ? 2 : 1, prev = S.story[n.id];
  const bonus = prev ? 20 : 40 + stars * 15;
  const actWas = actDone(n.act);
  S.story[n.id] = {stars:Math.max(stars, prev ? prev.stars : 0), t:Date.now()};
  ms.res = {stars, mist:ms.mist, xp:ms.xp + bonus}; ms.phase = 'debrief';
  addXP(bonus); bump('story', 1); SFX.win(); checkBadges(); save();
  if (!actWas && actDone(n.act)) setTimeout(() => celebrate('Act ' + n.act + ' cleared'), 500);
}

/* ============ BASE (story home) ============ */
function boardHtml() {
  return `<div class="board">${D.DOMS.map(d => {
    const os = D.OBJ.filter(o => o.dom === d.id);
    return `<div class="brow"><div class="lab"><span style="color:${DOMC[d.id]}">${d.n}.0 ${esc(d.t)}</span><span>${d.w}% of exam, ${Math.round(domM(d.id) * 100)}% mastered</span></div>
      <div class="cells">${os.map(o => { const m = objM(o.id).m; return `<button class="cell ${S.read[o.id] ? 'rd' : ''}" data-act="obj" data-id="${o.id}" title="${esc(o.id + ' ' + o.t + ': ' + Math.round(m * 100) + '%')}" aria-label="${esc(o.id + ' ' + o.t + ', ' + Math.round(m * 100) + ' percent mastered')}"><i style="height:${Math.max(4, Math.round(m * 100))}%;background:${DOMC[d.id]};opacity:${.3 + m * .6}"></i><b>${o.id}</b></button>`; }).join('')}</div></div>`;
  }).join('')}</div>`;
}
const ICO = {spk:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>', mute:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>', check:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>', play:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>', lock:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>', bolt:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>', chev:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>', flame:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c1 4-3 5-3 9a3 3 0 0 0 6 0c0-1-.5-2-1-3 3 1 5 4 5 7a7 7 0 0 1-14 0c0-6 7-8 7-13z"/></svg>', flask:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7.5 15h9"/></svg>', cards:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="3" width="14" height="16" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/></svg>'};

const mNum = n => ORDER.filter(x => x.kind === 'm' && x.idx <= n.idx).length;
function pathNode(n) {
  const done = S.story[n.id], open = nodeOpen(n), cur = curNode() === n, boss = n.kind === 'b';
  const lab = boss ? 'Boss fight' : 'Mission ' + mNum(n);
  const name = boss ? n.name : n.title;
  if (cur) { const first = n.brief[0], c = P.cast[first[0]] || {};
    return `<li class="pn cur"><span class="pd ${boss ? 'boss' : ''}">${boss ? ICO.bolt : ICO.play}</span><div class="pc"><div class="pl">${lab} · up next</div><h3>${esc(name)}</h3>
      <p class="pq">${esc(c.name ? c.name.split(' ')[0] + ': ' : '')}“${esc(first[1].length > 110 ? first[1].slice(0, 108) + '…' : first[1])}”</p>
      ${boss ? '' : `<div class="row" style="gap:6px;margin-top:8px">${n.obj.map(objTag).join('')}</div>`}
      <button class="btn wide" style="margin-top:12px" data-act="mission" data-id="${n.id}">${boss ? 'Fight ' + esc(n.name) : storyCount() ? 'Start mission' : 'Start your first shift'}</button></div></li>`; }
  if (done) return `<li class="pn done"><span class="pd">${ICO.check}</span><button class="pr" data-act="mission" data-id="${n.id}"><span><small>${lab}</small><b>${esc(name)}</b></span><em>${boss ? 'Beaten' : starStr(done.stars)}</em></button></li>`;
  return `<li class="pn lock"><span class="pd ${boss ? 'boss' : ''}">${boss ? ICO.bolt : ICO.lock}</span><button class="pr" data-act="mission" data-id="${n.id}" ${open ? '' : 'disabled'}><span><small>${lab}</small><b>${esc(name)}</b></span></button></li>`;
}
VIEWS.base = () => {
  const cur = curNode(), acts = P.story.acts, last = acts[acts.length - 1].n;
  const an = V.act || (cur ? cur.act : last), a = acts.find(x => x.n === an) || acts[0];
  const ns = ORDER.filter(n => n.act === a.n), dn = ns.filter(n => S.story[n.id]).length;
  return `<div class="eyebrow">Act ${a.n} of ${acts.length}${a.dom ? ' · ' + esc(DOMN[a.dom]) : ''}</div><h1 class="ttl">${esc(a.title)}</h1>
  <p class="sub">${esc(a.lore)}</p>
  <div class="row" style="margin-top:14px;flex-wrap:nowrap;gap:12px"><div style="flex:1">${bar(dn / ns.length)}</div><span class="muted" style="font-size:14px;white-space:nowrap">${dn} of ${ns.length}</span></div>
  ${!cur ? `<div class="pan sec hl"><h3>Campaign complete</h3><p class="muted" style="margin:6px 0 0">You finished every mission. Replay any of them for more stars.</p></div>${P.meta.next ? nextPanel(P.meta.next) : ''}` : ''}
  <ol class="path">${ns.map(pathNode).join('')}</ol>
  <h2>All acts</h2><div class="list">${acts.map(x => { const xs = ORDER.filter(n => n.act === x.n), xd = xs.filter(n => S.story[n.id]).length, op = nodeOpen(xs[0]), on = x.n === a.n;
    return `<button class="lrow ${on ? 'on' : ''}" data-act="actsel" data-n="${x.n}" ${op ? '' : 'disabled'}><span class="ln">${x.n}</span><span class="lt"><b>${esc(x.title)}</b><small>${op ? (xd === xs.length ? 'Done' : xd + ' of ' + xs.length + ' done') : 'Locked'}</small></span>${op ? ICO.chev : ICO.lock}</button>`; }).join('')}</div>
  <div class="row sec"><button class="btn alt sm" data-act="storymap">Full story map</button></div>`;
};

const readiness = () => { const ds = D.DOMS, tw = ds.reduce((a, d) => a + d.w, 0); return tw ? ds.reduce((a, d) => a + d.w * domM(d.id), 0) / tw : 0; };
function weakSpots(k) { return D.OBJ.map(o => ({o, m:objM(o.id).m, w:D.DOMS.find(d => d.id === o.dom).w})).sort((a, b) => (a.m - a.w / 400) - (b.m - b.w / 400)).slice(0, k); }
VIEWS.today = () => {
  const q = dailyQ(), dl = daysLeft(), cur = curNode(), r = readiness(), t = dayNum();
  const dt = new Date().toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric'});
  const sn = streakNow(), l = parseDay(S.streak.last), cl = coversLeft();
  const days = [6, 5, 4, 3, 2, 1, 0].map(k => { const d = t - k; const on = sn && l != null && d <= l && d > l - sn; return `<i class="${on ? 'on' : ''} ${k === 0 ? 'td' : ''}" title="${esc(dayStr(d))}"></i>`; }).join('');
  const lab = D.PBQS.length ? D.PBQS[t % D.PBQS.length] : null;
  const nodeName = cur ? (cur.kind === 'b' ? 'Boss: ' + cur.name : 'Mission ' + mNum(cur) + ': ' + cur.title) : '';
  let upT, upS, upB, upA, upId = '';
  if (q.ids.length) { upT = `${q.ids.length} card${q.ids.length === 1 ? '' : 's'}${cur ? ', then ' + esc(nodeName) : ''}`; upS = `${q.due.length} due for review and ${q.nw.length} new. Weakest areas first.`; upB = 'Continue'; upA = 'daily'; }
  else if (cur) { upT = esc(nodeName); upS = 'Cards are done for today. Next up is the story.'; upB = cur.kind === 'b' ? 'Fight the boss' : 'Start mission'; upA = 'mission'; upId = cur.id; }
  else { upT = 'All caught up'; upS = 'Cards are done and the story is finished. A quick mock exam keeps you sharp.'; upB = 'Quick mock exam'; upA = 'exam'; }
  const ws = weakSpots(3);
  const goal = Math.min(S.day.xp, S.set.goal);
  return `<div class="eyebrow">${esc(dt)}</div>
  <div class="pan rd"><div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:nowrap;gap:12px">
     <div><div class="lbl">Exam readiness</div><div class="bign">${Math.round(r * 100)}<small>%</small></div></div>
     <div style="text-align:right">${dl != null && dl >= 0 ? `<div class="lbl">${dl === 0 ? 'Exam' : 'Days left'}</div><div class="bign sm">${dl === 0 ? 'Today' : dl}</div>` : `<button class="lk" data-act="tab" data-t="me">Set your exam date</button>`}</div></div>
   <p class="muted" style="margin:4px 0 12px;font-size:14px">${esc(EX.code)} · aim for 80% before exam day. It grows as you master cards, get questions right and read notes.</p>
   <div class="dbars">${D.DOMS.map(d => `<div><div class="row" style="justify-content:space-between;font-size:14px"><span>${d.n}.0 ${esc(d.t)}</span><span class="muted">${Math.round(domM(d.id) * 100)}%</span></div>${bar(domM(d.id), DOMC[d.id])}</div>`).join('')}</div></div>
  <div class="pan sec hl"><div class="lbl" style="color:var(--acc)">Up next</div><h3 style="margin-top:4px">${upT}</h3><p class="muted" style="margin:4px 0 0;font-size:15px">${upS}</p>
   <div style="margin-top:12px">${bar(goal / S.set.goal)}</div><p class="muted" style="font-size:13px;margin:6px 0 0"><span data-count="${goal}" data-ck="dayxp">${goal}</span> / ${S.set.goal} XP today</p>
   <button class="btn wide" style="margin-top:12px" data-act="${upA}" ${upId ? `data-id="${upId}"` : ''} ${upA === 'exam' ? 'data-m="quick"' : ''}>${upB}</button>
   ${!q.ids.length ? `<div class="row" style="margin-top:8px"><button class="btn alt sm" data-act="more">Learn 10 more new cards</button></div>` : ''}</div>
  ${lab ? `<div class="pan sec trow"><span class="ti">${ICO.flask}</span><div style="flex:1"><div class="lbl">Hands-on lab of the day</div><b>${esc(lab.title)}</b>${S.best['lab_' + lab.id] ? `<div class="muted" style="font-size:13px">Best ${S.best['lab_' + lab.id]}%</div>` : ''}</div><button class="btn sm" data-act="todaylab" data-id="${esc(lab.id)}">Start</button></div>` : ''}
  <div class="pan sec"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div class="row" style="gap:8px;flex-wrap:nowrap"><span class="ti fl ${sn ? 'lit' : ''}" style="--fs:${(1 + Math.min(sn, 30) / 30 * .6).toFixed(2)}">${ICO.flame}</span><b><span data-count="${sn}" data-ck="streak">${sn}</span>-day streak</b></div><span class="muted" style="font-size:13px;text-align:right">${cl} shift cover${cl === 1 ? '' : 's'} left this week</span></div>
   <div class="wk">${days}</div><p class="muted" style="font-size:13px;margin:6px 0 0">Hit your daily XP goal to keep it going. A shift cover saves your streak if you miss a day.</p></div>
  <h2>Practice your weak spots</h2>
  <div class="list">${ws.map(w => `<div class="lrow"><span class="lt"><b>${w.o.id} ${esc(w.o.t)}</b><small>${Math.round(w.m * 100)}% mastered</small><span class="mini">${bar(w.m, DOMC[w.o.dom])}</span></span><button class="btn alt sm" data-act="drillobj" data-id="${w.o.id}" ${(QBYO[w.o.id] || []).length ? '' : 'disabled'}>Drill</button></div>`).join('')}</div>
  <div class="row sec"><button class="btn alt sm" data-act="tab" data-t="learn">Exam map and notes</button><button class="btn alt sm" data-act="tab" data-t="play">More practice</button></div>${legalFoot()}`;
};

/* ============ CARDS ============ */
const DECKS = () => [['daily', 'Daily run', 'Due cards plus today\u2019s new cards, weakest areas first.']].concat(D.DOMS.map(d => [d.id, d.t, 'Domain ' + d.n + ' deck'])).concat([
  ['acr', 'Acronyms', 'Acronyms from the exam\u2019s acronym list'], ['weak', 'Leeches', 'Cards you keep forgetting'], ['my', 'My cards', 'Cards you made yourself']]);
function deckFilter(k) {
  if (/^D\d$/.test(k)) return c => c.d === k && c.k !== 'acr';
  if (k === 'acr') return c => c.k === 'acr';
  if (k === 'my') return c => c.k === 'my';
  if (/^o:/.test(k)) { const o = k.slice(2); return c => c.o === o; }
  if (/^objs:/.test(k)) { const os = k.slice(5).split(','); return c => os.includes(c.o); }
  return c => c.k !== 'acr';
}
const leeches = () => allCards().filter(c => { const s = S.srs[c.id]; return s && (s.l >= 1 || (s.n >= 3 && s.b <= 1)); }).sort((a, b) => S.srs[b.id].l - S.srs[a.id].l);
VIEWS.cards = () => {
  const mast = masteredCount(), seen = Object.keys(S.srs).length, tot = allCards().length;
  return `<h1 class="ttl">Flashcards</h1>
  <p class="sub">Tap to flip. Swipe right if you knew it, left if you didn\u2019t. Missed cards come back sooner; known cards space out until exam day.</p>
  <div class="row sec" style="gap:18px"><div><div class="big">${mast}</div><span class="muted">mastered</span></div><div><div class="big">${seen}</div><span class="muted">started</span></div><div><div class="big">${tot}</div><span class="muted">in the deck</span></div></div>
  ${bar(mast / tot)}
  <h2>Pick a deck</h2>
  <div class="grid2">${DECKS().map(d => {
    let info = '';
    if (d[0] === 'daily') info = dailyQ().ids.length + ' cards ready';
    else if (d[0] === 'weak') info = leeches().length + ' cards';
    else { const f = deckFilter(d[0]), cs = allCards().filter(f), q = buildQueue(f, 15); info = `${cs.length} cards, ${q.due.length} due, ${cs.filter(c => cm(c.id) >= 1).length} mastered`; }
    return `<button class="tile" data-act="deck" data-k="${d[0]}" ${DOMC[d[0]] ? `style="border-color:${DOMC[d[0]]}"` : ''}><h3>${esc(d[1])}</h3><p>${esc(d[2])}</p><p>${esc(info)}</p></button>`; }).join('')}</div>
  <div class="pan sec"><h3 style="color:var(--acc)">Card options</h3>
    <label class="lb">New cards per day</label><div class="seg">${[10, 20, 30, 50].map(n => `<button data-act="set" data-k="newPerDay" data-v="${n}" aria-pressed="${S.set.newPerDay === n}">${n}</button>`).join('')}</div>
    <label class="lb">Card direction</label><div class="seg"><button data-act="set" data-k="reverse" data-v="0" aria-pressed="${!S.set.reverse}">Term first</button><button data-act="set" data-k="reverse" data-v="1" aria-pressed="${!!S.set.reverse}">Meaning first</button></div></div>`;
};
function startDeck(k, title) {
  let ids;
  if (k === 'daily') ids = dailyQ().ids;
  else if (k === 'weak') ids = leeches().slice(0, 40).map(c => c.id);
  else if (/^(o|objs):/.test(k)) { const f = deckFilter(k), q = buildQueue(f, 99); const rest = allCards().filter(c => f(c) && !q.ids.includes(c.id)).map(c => c.id); ids = q.ids.concat(shuffle(rest)); }
  else if (k === 'my') ids = shuffle(S.custom.map(c => c.id));
  else if (k.startsWith('ids:')) ids = k.slice(4).split(',').filter(id => CARD[id]);
  else { const q = buildQueue(deckFilter(k), 20); ids = q.ids.length ? q.ids : pick(allCards().filter(deckFilter(k)).map(c => c.id), 30); }
  ids = ids.slice(0, 80);
  if (!ids.length) { toast('Nothing to review here yet'); return; }
  const fromTab = V.tab, back = fromTab === 'learn' && V.oid ? {tab:'learn', sub:'obj', oid:V.oid} : fromTab === 'base' && V.ms ? {tab:'base', sub:null} : null;
  stopTimers();
  V = {tab:'cards', sub:'session', s:{k, title:title || 'Review', q:ids, i:0, flip:false, combo:0, xp:0, done:0, again:0, knew:0, back}};
  setHash('cards'); render(); window.scrollTo(0, 0);
}
function ctrlHtml(s) {
  const c = CARD[s.q[s.i]], st = S.srs[c.id], b = st ? st.b : 0, isNew = !st;
  const g = INT[Math.min(7, (isNew ? 0 : b) + 1)], e = INT[Math.min(7, (isNew ? 0 : b) + 2)];
  return s.flip ? `<div class="rate"><button class="r0" data-act="rate" data-r="0">Again<small>${ivl(0)}</small></button><button class="r1" data-act="rate" data-r="1">Good<small>${ivl(g)}</small></button><button class="r2" data-act="rate" data-r="2">Easy<small>${ivl(e)}</small></button></div>`
    : `<button class="btn wide" data-act="flip" style="min-height:60px">Show answer</button>`;
}
VIEWS['cards:session'] = () => {
  const s = V.s;
  if (s.i >= s.q.length) return sessionDone();
  const c = CARD[s.q[s.i]]; if (!c) { s.i++; return VIEWS['cards:session'](); }
  const rev = S.set.reverse && c.k !== 'my', fr = rev ? c.a : c.q, bk = rev ? c.q : c.a;
  const st = S.srs[c.id], b = st ? st.b : 0, isNew = !st;
  return `<div class="row" style="justify-content:space-between">${backBtn('Stop', 'endsession')}<div class="combo" id="combo">${s.combo >= 2 ? 'x' + mult(s.combo) + ' combo ' + s.combo : ''}</div></div>
  ${bar(s.i / s.q.length)}
  <div class="stage" id="stage"><div class="hint l" id="hl">AGAIN</div><div class="hint r" id="hr">GOT IT</div>
   <div id="sw" style="position:absolute;inset:0"><div class="fc ${s.flip ? 'flip' : ''}" id="fc">
    <div class="face front"><div class="meta"><span>${esc(c.o)} ${esc((OB[c.o] || {}).t || '')}</span><span>${isNew ? 'New' : '<span class="dots">' + [1, 2, 3, 4].map(n => `<i class="${b >= n ? 'on' : ''}"></i>`).join('') + '</span>'}</span></div>
      <div class="txt ${fr.length > 38 ? 'long' : ''}">${esc(fr)}</div><div class="meta" style="justify-content:center;font-weight:500;opacity:.75">Tap to flip</div></div>
    <div class="face rear"><div class="meta"><span style="color:var(--acc)">${esc(fr.length > 40 ? fr.slice(0, 40) + '\u2026' : fr)}</span><span class="muted">${s.i + 1}/${s.q.length}</span></div><div class="txt">${esc(bk)}</div>
      <div class="row" style="justify-content:center">${aiBtn('card', c.id)}</div></div>
   </div></div></div>
  <div id="ctrl">${ctrlHtml(s)}</div>
  <p class="muted" style="font-size:13px;text-align:center;margin-top:10px">Keys: space flips, 1 again, 2 good, 3 easy</p>`;
};
function sessionDone() {
  const s = V.s, acc = pct(s.knew, s.done), more = s.k === 'daily' && dailyQ().ids.length;
  return `<div class="pan" style="text-align:center">${sprite('up')}<h1 class="ttl" style="color:var(--acc)">Run complete</h1>
   <p class="sub" style="margin-inline:auto">${s.done} reviews, ${acc}% known on the first try, best combo ${s.best || 0}. You earned ${s.xp} XP.</p>
   <div class="row" style="justify-content:center;margin-top:16px">${more ? '<button class="btn" data-act="daily">Keep going</button>' : ''}<button class="btn ${more ? 'alt' : ''}" data-act="endsession">Done</button></div></div>`;
}
function flip() { const s = V.s; if (!s || s.i >= s.q.length) return; s.flip = !s.flip; SFX.flip(); const fc = $('#fc'), ct = $('#ctrl'); if (fc && ct) { fc.classList.toggle('flip', s.flip); ct.innerHTML = ctrlHtml(s); } else render(); }
function rate(r, x, y) {
  const s = V.s; if (!s || !s.flip || s.i >= s.q.length) return;
  const id = s.q[s.i]; s.seen = s.seen || {}; const firstTime = !s.seen[id]; s.seen[id] = 1;
  rateCard(id, r); S.stats.reviews++; s.done++; bump('cards', 1);
  if (r === 0) { s.combo = 0; s.again++; s.q.splice(Math.min(s.i + 4, s.q.length), 0, id); SFX.no(); buzz(25); }
  else { s.combo++; if (firstTime) s.knew++; s.best = Math.max(s.best || 0, s.combo); S.stats.comboBest = Math.max(S.stats.comboBest, s.combo); if (s.combo % 5 === 0) SFX.combo(); else SFX.ok(); buzz(8); }
  const gain = Math.round([1, 3, 4][r] * mult(s.combo)); s.xp += gain;
  const st = $('#stage'); const rc = st ? st.getBoundingClientRect() : {left:innerWidth / 2, top:innerHeight / 2, width:0};
  addXP(gain, x != null ? x : rc.left + rc.width / 2, y != null ? y : rc.top + 40);
  s.i++; s.flip = false; checkBadges(); save(); render();
  const cb = $('#combo'); if (cb && s.combo >= 2) cb.classList.add('bump');
}
function bindSwipe() {
  const st = $('#stage'), sw = $('#sw'); if (!st || !sw) return;
  let x0 = null, y0 = 0, dx = 0, moved = false;
  st.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; });
  st.addEventListener('pointermove', e => { if (x0 == null) return; dx = e.clientX - x0; if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - y0)) { moved = true; sw.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`; const k = Math.min(1, Math.abs(dx) / 90); $('#hl').style.opacity = dx < 0 ? k : 0; $('#hr').style.opacity = dx > 0 ? k : 0; } });
  st.addEventListener('pointerup', e => { if (x0 == null) return; const was = moved; x0 = null; sw.style.transform = ''; $('#hl').style.opacity = 0; $('#hr').style.opacity = 0;
    if (!was) { if (!e.target.closest('button')) flip(); return; }
    if (Math.abs(dx) > 90) { if (V.s.flip) rate(dx > 0 ? 1 : 0, e.clientX, e.clientY); else flip(); } });
  st.addEventListener('pointercancel', () => { x0 = null; sw.style.transform = ''; });
}
document.addEventListener('keydown', e => {
  if (e.target.matches('input,textarea,select')) return;
  if (V.sub === 'session') { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } else if (['1', '2', '3'].includes(e.key)) rate(+e.key - 1); else if (e.key === 'ArrowLeft') rate(0); else if (e.key === 'ArrowRight') rate(1); }
  else if (['boss', 'drill', 'blitz', 'mission'].includes(V.sub) && /^[1-6]$/.test(e.key)) { const b = document.querySelectorAll('[data-act="ans"],[data-act="sans"],[data-act="cans"],[data-act="smul"],[data-act="rpans"]')[+e.key - 1]; if (b && !b.disabled) b.click(); }
});

/* ============ LEARN ============ */
VIEWS.learn = () => {
  const f = V.f || 'all', os = D.OBJ.filter(o => f === 'all' || o.dom === f);
  return `<h1 class="ttl">Learn</h1>
  <p class="sub">Notes for every ${esc(EX.code)} objective: the facts that get tested and the traps that catch people. Read one, then lock it in with its cards and questions.</p>
  <div class="row sec"><button class="btn alt sm" data-act="look">Search terms</button><button class="btn alt sm" data-act="my">My cards (${S.custom.length})</button><button class="btn alt sm" data-act="addcard">Log something I missed</button></div>
  <div class="pan sec"><div class="row" style="justify-content:space-between"><h3>Exam map</h3><span class="muted" style="font-size:14px">Tap a square to study it</span></div>
    <p class="muted" style="margin:4px 0 12px;font-size:14px">One square per ${esc(EX.code)} objective. It fills as you master its cards, answer its questions and read its notes. A dot means notes read.</p>${boardHtml()}</div>
  <div class="seg sec">${['all'].concat(D.DOMS.map(d => d.id)).map(k => `<button data-act="lf" data-k="${k}" aria-pressed="${f === k}">${k === 'all' ? 'All' : esc(DOMN[k])}</button>`).join('')}</div>
  <div style="margin-top:12px;display:grid;gap:8px">${os.map(o => { const m = objM(o.id); return `<button class="tile" data-act="obj" data-id="${o.id}" style="border-left:6px solid ${DOMC[o.dom]}"><div class="row" style="justify-content:space-between"><h3>${o.id} ${esc(o.t)}</h3><span class="muted" style="font-size:14px">${S.read[o.id] ? 'Read, ' : ''}${Math.round(m.m * 100)}%</span></div><p>${esc(o.full)}</p><div style="margin-top:8px">${bar(m.m, DOMC[o.dom])}</div></button>`; }).join('')}</div>`;
};
VIEWS['learn:obj'] = () => {
  const o = OB[V.oid]; if (!o) return VIEWS.learn();
  const m = objM(o.id), cs = CBYO[o.id] || [], qs = QBYO[o.id] || [];
  const i = D.OBJ.indexOf(o), prev = D.OBJ[i - 1], next = D.OBJ[i + 1];
  const inStory = ORDER.filter(n => n.kind === 'm' && n.obj.includes(o.id));
  return `${backBtn('All objectives', 'learnhome')}
  <div class="pan" style="border-color:${DOMC[o.dom]}">${domTag(o.dom)}
   <h1 class="ttl" style="margin-top:8px">${o.id} ${esc(o.t)}</h1><p class="sub">${esc(o.full)}.</p>
   <div style="margin-top:12px">${bar(m.m, DOMC[o.dom])}</div>
   <p class="muted" style="font-size:14px;margin:6px 0 0">${Math.round(m.m * 100)}% mastered: ${m.mastered}/${m.cs} cards mastered, ${m.seen ? Math.round(m.qa * 100) + '% question accuracy' : 'no questions answered yet'}, notes ${m.rd ? 'read' : 'not read'}.</p>
   <div class="row" style="margin-top:14px"><button class="btn" data-act="deck" data-k="o:${o.id}" ${cs.length ? '' : 'disabled'}>Study ${cs.length} cards</button><button class="btn alt" data-act="drillobj" data-id="${o.id}" ${qs.length ? '' : 'disabled'}>Drill ${qs.length} questions</button></div>
   ${inStory.length ? `<p class="muted" style="font-size:14px;margin:10px 0 0">In the story: ${inStory.map(n => `<button class="lk" data-act="mission" data-id="${n.id}">${esc(n.title)}</button>`).join(', ')}</p>` : ''}</div>
  <h2>Key points</h2><ul class="pts">${o.pts.map(p => `<li>${fmtPts(p)}</li>`).join('')}</ul>
  <div class="trap"><h3>Exam traps</h3>${o.traps.map(t => `<p>${esc(t)}</p>`).join('')}</div>
  <div class="row sec">${S.read[o.id] ? '<span class="muted">\u2713 Marked as read</span>' : `<button class="btn" data-act="read" data-id="${o.id}">Mark as read (+15 XP)</button>`}
   ${AI ? `<button class="btn alt" data-act="ai" data-k="obj" data-id="${o.id}">Explain it simply</button><button class="btn alt" data-act="gen" data-id="${o.id}">Make 5 new questions</button>` : ''}</div>
  <details class="sec"><summary style="cursor:pointer;font-family:var(--pix);font-size:28px;color:var(--acc);min-height:44px">All ${cs.length} cards in this objective</summary>
  <div style="display:grid;gap:6px;margin-top:8px">${cs.map(c => `<div class="pan" style="padding:10px 12px"><div class="row" style="justify-content:space-between"><b>${esc(c.q)}</b><span class="dots" style="color:var(--acc)">${[1, 2, 3, 4].map(n => `<i class="${(S.srs[c.id] || {}).b >= n ? 'on' : ''}"></i>`).join('')}</span></div><div class="muted" style="font-size:15px">${esc(c.a)}</div></div>`).join('') || '<div class="empty">No cards yet. Add your own with \u201cLog something I missed\u201d.</div>'}</div></details>
  <div class="row sec" style="justify-content:space-between">${prev ? `<button class="btn alt sm" data-act="obj" data-id="${prev.id}">\u2190 ${prev.id} ${esc(prev.t)}</button>` : '<span></span>'}${next ? `<button class="btn alt sm" data-act="obj" data-id="${next.id}">${next.id} ${esc(next.t)} \u2192</button>` : ''}</div>`;
};
VIEWS['learn:look'] = () => `${backBtn('Learn', 'learnhome')}<h1 class="ttl">Search terms</h1>
  <input class="inp sec" id="lookq" data-in="look" data-autofocus placeholder="Search ${D.LOOK.length} terms, commands and acronyms" value="${esc(V.q || '')}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div id="lookres">${lookRes()}</div>`;
function lookRes() {
  const q = (V.q || '').trim().toLowerCase();
  const r = q ? D.LOOK.filter(x => x.t.toLowerCase().includes(q) || x.d.toLowerCase().includes(q)).sort((a, b) => (b.t.toLowerCase().startsWith(q)) - (a.t.toLowerCase().startsWith(q))) : D.LOOK;
  return `<p class="muted" style="font-size:14px">${r.length} result${r.length === 1 ? '' : 's'}</p>` + r.slice(0, 80).map(x => `<div class="pan" style="padding:10px 12px;margin-top:8px"><div class="row" style="justify-content:space-between"><b>${esc(x.t)}</b><button class="lk" data-act="obj" data-id="${x.o}">${esc(x.o)}</button></div><div class="muted" style="font-size:15px">${esc(x.d)}</div></div>`).join('') + (r.length > 80 ? '<p class="muted">Keep typing to narrow it down.</p>' : '');
}
VIEWS['learn:my'] = () => `${backBtn('Learn', 'learnhome')}<h1 class="ttl">My cards</h1>
  <p class="sub">Your own cards join the daily run and spaced repetition like the rest. Use them to log questions you miss on practice tests.</p>
  <div class="row sec"><button class="btn" data-act="addcard">New card</button>${S.custom.length ? '<button class="btn alt" data-act="deck" data-k="my">Study my cards</button>' : ''}</div>
  <div style="display:grid;gap:8px;margin-top:14px">${S.custom.slice().reverse().map(c => `<div class="pan" style="padding:10px 12px"><div class="row" style="justify-content:space-between"><b>${esc(c.q)}</b>${objTag(c.o)}</div><div class="muted">${esc(c.a)}</div><div class="row" style="margin-top:6px"><button class="btn alt sm" data-act="editcard" data-id="${c.id}">Edit</button><button class="btn alt sm" data-act="delcard" data-id="${c.id}">Delete</button></div></div>`).join('') || '<div class="empty">No cards yet.</div>'}</div>`;
VIEWS['learn:add'] = () => {
  const c = V.edit ? CARD[V.edit] : null, pre = V.pre || {};
  return `${backBtn('My cards', 'my')}<h1 class="ttl">${c ? 'Edit card' : 'New card'}</h1>
  <form id="cardform"><label class="lb" for="cf_q">Front (term or question)</label><textarea class="inp" id="cf_q" required>${esc(c ? c.q : pre.q || '')}</textarea>
  <label class="lb" for="cf_a">Back (answer)</label><textarea class="inp" id="cf_a" required>${esc(c ? c.a : pre.a || '')}</textarea>
  <label class="lb" for="cf_o">Objective</label><select class="inp" id="cf_o">${D.OBJ.map(o => `<option value="${o.id}" ${(c ? c.o : pre.o || D.OBJ[0].id) === o.id ? 'selected' : ''}>${o.id} ${esc(o.t)}</option>`).join('')}</select>
  <button class="btn wide sec" type="submit">${c ? 'Save changes' : 'Add card'}</button></form>`;
};

/* ============ PLAY ============ */
const missionsPanel = () => { const ms = missions(); return `<div class="pan sec"><h3>Today’s missions</h3>
    ${ms.map(m => { const v = Math.min(S.day[m[0]] || 0, m[1]), done = S.day.mis[m[0] + m[1]]; return `<div style="margin-top:10px"><div class="row" style="justify-content:space-between"><span>${done ? '✓ ' : ''}${esc(m[2])}</span><span class="muted">${m[0] === 'blitzBest' ? v : v + '/' + m[1]}</span></div>${bar(v / m[1], done ? 'var(--good)' : '')}</div>`; }).join('')}
    <p class="muted" style="font-size:14px;margin:10px 0 0">Each one pays 40 XP. New ones every day.</p></div>`; };
VIEWS.play = () => {
  const wkN = D.QS.filter(q => q.wk).length;
  return `<h1 class="ttl">Practice</h1><p class="sub">Every game pulls from the same exam content, so playing counts as studying.</p>${missionsPanel()}
  <h2>Boss rematches</h2><p class="muted" style="margin-top:-4px">Practice fights. Right answers hit the boss, three in a row lands a critical hit, three mistakes and you\u2019re out.</p>
  <div class="grid2">${P.story.bosses.map(b => `<button class="tile" data-act="bossgo" data-id="${b.id}" style="border-color:${b.dom ? DOMC[b.dom] : 'var(--acc)'}"><div class="row" style="flex-wrap:nowrap">${sprite(b.boss)}<div><h3>${esc(b.name)}</h3><p>${b.dom ? esc(DOMN[b.dom]) : 'Every domain'}, ${b.hp} HP</p><p>${S.bosses[b.id] ? '\u2713 Defeated ' + S.bosses[b.id] + '\u00d7' : 'Not defeated yet'}</p></div></div></button>`).join('')}</div>
  <h2>Arcade</h2><div class="grid2">
   <button class="tile" data-act="blitz" data-src="all"><h3>Blitz: terms</h3><p>60 seconds, pick the right meaning. Wrong answers cost 3 seconds. Best ${S.best.bz_all || 0}</p></button>
   <button class="tile" data-act="blitz" data-src="acr"><h3>Blitz: acronyms</h3><p>Expand exam acronyms against the clock. Best ${S.best.bz_acr || 0}</p></button>
   <button class="tile" data-act="blitz" data-src="cmd"><h3>Blitz: commands</h3><p>Commands and tools only. Best ${S.best.bz_cmd || 0}</p></button>
   <button class="tile" data-act="match"><h3>Match</h3><p>Pair six terms with their meanings as fast as you can. Best ${S.best.match ? S.best.match + 's' : '\u2014'}</p></button></div>
  <h2>Training</h2><div class="grid2">
   <button class="tile" data-act="drills"><h3>Drills</h3><p>Untimed questions by domain with instant explanations.</p></button>
   <button class="tile" data-act="labs"><h3>Labs</h3><p>${D.PBQS.length} hands-on tasks: order steps, match, sort and type commands.</p></button>
   ${wkN ? `<button class="tile" data-act="weakgo"><h3>Practice test misses</h3><p>${wkN} questions rebuilt from practice-test questions you missed.</p></button>` : ''}
   <button class="tile" data-act="missed"><h3>Retry misses</h3><p>${missedIds().length} questions you last got wrong.</p></button></div>
  <h2>Exam hall</h2><div class="grid2">
   <button class="tile" data-act="exam" data-m="full" style="border-color:var(--acc)"><h3>Full mock exam</h3><p>${EX.n} questions, ${EX.minutes} minutes, weighted like the real ${esc(EX.code)}. Scored ${EX.lo}\u2013${EX.hi}, pass at ${EX.pass_}.</p></button>
   <button class="tile" data-act="exam" data-m="quick"><h3>Quick mock</h3><p>20 weighted questions in 20 minutes.</p></button></div>
  ${S.exam ? `<div class="pan sec" style="border-color:var(--acc)"><b>You have an exam in progress.</b><div class="row" style="margin-top:8px"><button class="btn sm" data-act="examresume">Resume</button><button class="btn alt sm" data-act="examdrop">Discard</button></div></div>` : ''}`;
};
function qBlock(q, order, pickI, opts = {}) {
  const ans = pickI != null, act = opts.act || (V.sub === 'mission' ? 'cans' : 'ans');
  return `<div class="q">${esc(q.q)}</div>${order.map((oi, i) => { let cl = 'opt'; if (ans) { if (oi === q.a) cl += ' ok'; else if (i === pickI) cl += ' no'; }
    return `<button class="${cl}" data-act="${act}" data-i="${i}" ${ans ? 'disabled' : ''}>${esc(q.o[oi])}</button>`; }).join('')}
   ${ans ? `<div class="exp"><b style="color:${order[pickI] === q.a ? 'var(--good)' : 'var(--bad)'}">${order[pickI] === q.a ? 'Correct.' : 'Not quite.'}</b> ${esc(q.e)}${q.gen ? ' <span class="muted">(AI-written question: double-check anything surprising.)</span>' : ''}${whyWrong(q, order, pickI)}</div>
   <div class="row" style="margin-top:12px">${opts.next || ''}${aiBtn('q', q.id + '|' + order[pickI], 'Explain more')}<button class="btn alt sm" data-act="q2card" data-id="${esc(q.id)}">Save as card</button></div>` : ''}`;
}
function whyWrong(q, order, pickI) {
  if (!q.w) return ''; const picked = order[pickI];
  const wr = order.filter(oi => oi !== q.a && q.w[oi]).sort((a, b) => (b === picked) - (a === picked));
  return wr.length ? `<div class="whyno"><b>Why the others are wrong</b>${wr.map(oi => `<p><span class="x">${oi === picked ? 'Your pick: ' : ''}${esc(q.o[oi])}.</span> ${esc(q.w[oi])}</p>`).join('')}</div>` : '';
}
function questionPool(filter, n) {
  const qs = D.QS.concat(S.cq).filter(filter);
  const tier = q => { const s = S.qs[q.id]; return !s ? 1 : s.last === 0 ? 0 : 2; };
  const g = [[], [], []]; shuffle(qs).forEach(q => g[tier(q)].push(q));
  return g[0].concat(g[1], g[2]).slice(0, n).map(q => q.id);
}
/* ---- boss ---- */
function startBoss(id, story) {
  const b = BOSS(id); if (!b) return;
  const pool = questionPool(q => !b.dom || q.d === b.dom, 40);
  const stg = b.steps && b.steps.length ? b.steps : null;
  V = {tab:story ? 'base' : 'play', sub:'boss', b:{id, story:!!story, hp:b.hp, max:b.hp, hearts:3, streak:0, pool, i:0, order:null, pick:null, stage:stg ? 0 : null, st:stg ? initSt(stg[0]) : null}};
  newOrder(V.b); setHash(V.tab); render(); window.scrollTo(0, 0);
}
function newOrder(st) { const q = Q[st.pool[st.i]]; st.order = q ? shuffle(q.o.map((_, i) => i)) : []; st.pick = null; }
function bossArena(st, b) {
  return `<div class="pan"><div class="arena">${sprite(b.boss, 'sprite' + (st.hitAnim ? ' hit' : ''))}<div><h3 style="color:var(--acc)">${esc(b.name)}</h3><p class="muted" style="margin:2px 0 8px;font-style:italic">\u201c${esc(b.line)}\u201d</p>
   <div class="hp"><i style="width:${pct(st.hp, st.max)}%"></i></div><div class="row" style="justify-content:space-between;margin-top:6px"><div class="hearts">${[0, 1, 2].map(i => heart(i < st.hearts)).join('')}</div><span class="muted" style="font-size:14px">${st.hp}/${st.max} HP${st.streak >= 2 ? ', crit ready' : ''}</span></div></div></div></div>`;
}
function bossStage(ok, el) {
  const st = V.b, s = BOSS(st.id).steps[st.stage], r = el ? el.getBoundingClientRect() : {left:innerWidth / 2, top:innerHeight / 3, width:0};
  if (ok) { const d = s.dmg || 3; st.hp = Math.max(0, st.hp - d); st.hitAnim = 1; SFX.ok(); buzz(15); toast('Stage cleared: ' + d + ' damage'); addXP(10, r.left + r.width / 2, r.top); }
  else { st.hearts--; st.streak = 0; st.hitAnim = 0; SFX.no(); buzz([30, 30, 30]); }
  checkBadges(); save(); render(); V.b.hitAnim = 0;
}
function bossNext() {
  const st = V.b, b = BOSS(st.id); if (st.stage == null) return;
  st.stage++;
  if (st.hp <= 0 || st.hearts <= 0 || st.stage >= b.steps.length) { st.stage = null; st.st = null; }
  else st.st = initSt(b.steps[st.stage]);
  render(); window.scrollTo(0, 0);
}
VIEWS['play:boss'] = VIEWS['base:boss'] = () => {
  const st = V.b, b = BOSS(st.id);
  if (st.stage != null) { const s = b.steps[st.stage], ss = st.st, over = st.hp <= 0 || st.hearts <= 0;
    return `${backBtn('Flee', st.story ? 'storyhome' : 'playhome')}${bossArena(st, b)}
    <div class="pan sec"><div class="row" style="justify-content:space-between"><span class="tag">Hands-on stage ${st.stage + 1} of ${b.steps.length}</span><span class="muted" style="font-size:14px">Clear it for ${s.dmg || 3} damage. Miss and lose a heart.</span></div>
    ${stepHead(null, s)}${stepBody(s, ss)}
    ${ss.done ? `${stepExp(s, ss)}<div class="row" style="margin-top:12px"><button class="btn" data-act="bnext" data-autofocus>${over ? 'See how it went' : st.stage + 1 < b.steps.length ? 'Next stage' : 'Finish it with questions'}</button></div>` : ''}</div>`; }
  if (st.hp <= 0 || st.hearts <= 0 || st.i >= st.pool.length) return bossEnd();
  const q = Q[st.pool[st.i]];
  return `${backBtn('Flee', st.story ? 'storyhome' : 'playhome')}
  <div class="pan"><div class="arena">${sprite(b.boss, 'sprite' + (st.hitAnim ? ' hit' : ''))}<div><h3 style="color:var(--acc)">${esc(b.name)}</h3><p class="muted" style="margin:2px 0 8px;font-style:italic">\u201c${esc(b.line)}\u201d</p>
   <div class="hp"><i style="width:${pct(st.hp, st.max)}%"></i></div><div class="row" style="justify-content:space-between;margin-top:6px"><div class="hearts">${[0, 1, 2].map(i => heart(i < st.hearts)).join('')}</div><span class="muted" style="font-size:14px">${st.hp}/${st.max} HP${st.streak >= 2 ? ', crit ready' : ''}</span></div></div></div></div>
  <div class="pan sec">${objTag(q.ob)}${qBlock(q, st.order, st.pick, {act:'ans', next:`<button class="btn sm" data-act="qnext" data-autofocus>Next attack</button>`})}</div>`;
};
function bossEnd() {
  const st = V.b, b = BOSS(st.id), win = st.hp <= 0, n = NODE[b.id];
  if (!st.over) { st.over = 1;
    if (win) { const first = !S.bosses[b.id]; S.bosses[b.id] = (S.bosses[b.id] || 0) + 1; addXP(first ? 160 : 90); bump('boss', 1); SFX.win(); buzz([40, 30, 60]);
      if (st.story && n) { const actWas = actDone(n.act); setTimeout(() => { if (!actWas && actDone(n.act)) celebrate('Act ' + n.act + ' cleared'); else confetti(40); }, 400); const stars = st.hearts >= 3 ? 3 : st.hearts === 2 ? 2 : 1; const prev = S.story[n.id]; S.story[n.id] = {stars:Math.max(stars, prev ? prev.stars : 0), t:Date.now()}; bump('story', 1); st.stars = stars; } }
    else addXP(20);
    checkBadges(); save(); }
  return `<div class="pan" style="text-align:center">${sprite(win ? 'up' : b.boss)}<h1 class="ttl" style="color:${win ? 'var(--good)' : 'var(--bad)'}">${win ? esc(b.name) + ' defeated' : 'You were knocked out'}</h1>
   ${win && st.story ? `<div class="stars">${starStr(st.stars)}</div>` : ''}
   <p class="sub" style="margin-inline:auto">${win ? (S.bosses[b.id] === 1 ? 'First defeat bonus: 160 XP.' : '90 XP.') : st.i >= st.pool.length ? 'The boss ran out of questions before you finished it.' : 'Three wrong answers. Your misses are saved to Retry misses.'}</p></div>
   ${win && st.story && n ? `<div class="sec">${b.win.map(dlgLine).join('')}</div>${storyEnd(n)}` : `<div class="row sec" style="justify-content:center"><button class="btn" data-act="${st.story ? 'sboss' : 'bossgo'}" data-id="${b.id}">${win ? 'Fight again' : 'Rematch'}</button><button class="btn alt" data-act="${st.story ? 'storyhome' : 'playhome'}">Back</button></div>`}`;
}
/* ---- drills ---- */
VIEWS['play:drills'] = () => `${backBtn('Play', 'playhome')}<h1 class="ttl">Drills</h1><p class="sub">Untimed. You see the explanation after every answer. Correct answers pay 5 XP.</p>
  <div class="grid2 sec">${D.DOMS.map(d => { const n = D.QS.concat(S.cq).filter(q => q.d === d.id).length, a = qAcc(q => q.d === d.id); return `<button class="tile" data-act="drilldom" data-id="${d.id}" style="border-color:${DOMC[d.id]}"><h3>${esc(d.t)}</h3><p>${n} questions${a == null ? '' : ', ' + a + '% accuracy'}</p></button>`; }).join('')}
  <button class="tile" data-act="drillmix"><h3>Mixed bag</h3><p>25 random questions across all domains.</p></button></div>
  ${S.cq.length ? `<div class="pan sec"><b>${S.cq.length} AI-made questions</b> are in your bank and show up in drills and bosses.</div>` : ''}`;
function startDrill(ids, title, back) {
  if (!ids.length) { toast('No questions here yet'); return; }
  stopTimers(); V = {tab:V.tab, sub:'drill', d:{pool:ids, i:0, order:null, pick:null, right:0, title, back:back || {tab:'play', sub:'drills'}}};
  newOrder(V.d); render(); window.scrollTo(0, 0);
}
VIEWS['play:drill'] = VIEWS['learn:drill'] = VIEWS['me:drill'] = VIEWS['base:drill'] = () => {
  const st = V.d;
  if (st.i >= st.pool.length) { if (!st.over) { st.over = 1; save(); }
    return `<div class="pan" style="text-align:center"><h1 class="ttl" style="color:var(--acc)">Drill done</h1><p class="sub" style="margin-inline:auto">${st.right} of ${st.pool.length} correct (${pct(st.right, st.pool.length)}%).</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn" data-act="drillback">Back</button>${missedIds().length ? '<button class="btn alt" data-act="missed">Retry misses</button>' : ''}</div></div>`; }
  const q = Q[st.pool[st.i]];
  return `${backBtn('Quit drill', 'drillback')}<div class="row" style="justify-content:space-between"><b>${esc(st.title)}</b><span class="muted">${st.i + 1}/${st.pool.length}, ${st.right} right</span></div>${bar(st.i / st.pool.length)}
  <div class="pan sec">${objTag(q.ob)}${qBlock(q, st.order, st.pick, {act:'ans', next:`<button class="btn sm" data-act="qnext" data-autofocus>${st.i + 1 < st.pool.length ? 'Next' : 'Finish'}</button>`})}</div>`;
};
function answer(i, el) {
  const st = V.sub === 'boss' ? V.b : V.d; if (!st || st.pick != null) return;
  const q = Q[st.pool[st.i]]; st.pick = i; const ok = st.order[i] === q.a; recordQ(q.id, ok);
  const r = el ? el.getBoundingClientRect() : {left:innerWidth / 2, top:innerHeight / 2, width:0};
  if (V.sub === 'boss') {
    if (ok) { const dmg = st.streak >= 2 ? 2 : 1; st.hp = Math.max(0, st.hp - dmg); st.streak++; st.hitAnim = 1; SFX.ok(); buzz(15); if (dmg === 2) toast('Critical hit'); addXP(6, r.left + r.width / 2, r.top); }
    else { st.hearts--; st.streak = 0; st.hitAnim = 0; SFX.no(); buzz([30, 30, 30]); }
  } else { if (ok) { st.right++; SFX.ok(); addXP(5, r.left + r.width / 2, r.top); } else SFX.no(); }
  checkBadges(); save(); render();
  if (V.sub === 'boss') V.b.hitAnim = 0;
}
function qnext() { const st = V.sub === 'boss' ? V.b : V.d; if (!st || st.pick == null) return; st.i++; if (st.i < st.pool.length) newOrder(st); render(); window.scrollTo(0, 0); }
/* ---- blitz ---- */
const CMD_OBJ = () => P.meta.cmdObjs || [];
const blitzPool = src => allCards().filter(c => src === 'acr' ? c.k === 'acr' : src === 'cmd' ? CMD_OBJ().includes(c.o) && c.q.length < 34 && !c.q.endsWith('?') : c.k !== 'acr' && c.q.length < 40 && !c.q.endsWith('?') && !c.q.endsWith('.'));
function startBlitz(src) {
  const pool = blitzPool(src); if (pool.length < 8) { toast('Not enough cards for this round yet'); return; }
  stopTimers(); V = {tab:'play', sub:'blitz', z:{src, pool, t:60, score:0, combo:0, best:0, n:0, right:0, miss:[], cur:null, lock:false, end:false}};
  nextBlitz(); setHash('play'); render();
  TIMER = setInterval(() => { const z = V.z; if (!z || V.sub !== 'blitz') return stopTimers(); z.t = Math.max(0, z.t - .1); const el = $('#bzt'); if (el) { el.style.width = (z.t / 60 * 100) + '%'; $('#bzs').textContent = Math.ceil(z.t) + 's'; } if (z.t <= 0) { stopTimers(); endBlitz(); } }, 100);
}
function nextBlitz() {
  const z = V.z, c = z.pool[Math.random() * z.pool.length | 0];
  let same = z.pool.filter(x => x.o === c.o && x.a !== c.a); if (same.length < 3) same = z.pool.filter(x => x.d === c.d && x.a !== c.a); if (same.length < 3) same = z.pool.filter(x => x.a !== c.a);
  const opts = shuffle([c.a].concat(pick(same, 3).map(x => x.a)));
  z.cur = {c, opts, ans:opts.indexOf(c.a), pick:null};
}
VIEWS['play:blitz'] = () => {
  const z = V.z; if (z.end) return blitzEnd();
  const k = z.cur;
  return `<div class="row" style="justify-content:space-between">${backBtn('Quit', 'playhome')}<div class="combo">${z.combo >= 2 ? 'x' + mult(z.combo) : ''} ${z.score}</div></div>
  <div class="hp" style="border-color:var(--acc)"><i id="bzt" style="width:${z.t / 60 * 100}%;background:var(--acc);transition:none"></i></div><div class="row" style="justify-content:space-between;margin:4px 0 10px"><span class="muted" id="bzs">${Math.ceil(z.t)}s</span><span class="muted">${z.right} right</span></div>
  <div class="face front" style="position:relative;min-height:130px"><div class="txt ${k.c.q.length > 26 ? 'long' : ''}">${esc(k.c.q)}</div></div>
  ${k.opts.map((o, i) => { let cl = 'opt'; if (k.pick != null) { if (i === k.ans) cl += ' ok'; else if (i === k.pick) cl += ' no'; } return `<button class="${cl}" data-act="ans" data-i="${i}" ${k.pick != null ? 'disabled' : ''} style="font-size:15px">${esc(o)}</button>`; }).join('')}`;
};
function blitzAns(i) {
  const z = V.z; if (!z || z.lock || z.end) return; const k = z.cur; k.pick = i; z.n++;
  if (i === k.ans) { z.combo++; z.right++; z.score += Math.round(10 * mult(z.combo)); SFX.ok(); buzz(6); if (z.combo % 5 === 0) SFX.combo(); }
  else { z.combo = 0; z.t = Math.max(0, z.t - 3); z.miss.push(k.c.id); SFX.no(); buzz(25); }
  z.best = Math.max(z.best, z.combo); z.lock = true; render();
  setTimeout(() => { if (V.z !== z || z.end) return; z.lock = false; nextBlitz(); render(); }, i === k.ans ? 260 : 900);
}
function endBlitz() {
  const z = V.z; if (!z || z.end) return; z.end = true;
  const key = 'bz_' + z.src; z.prev = S.best[key] || 0; S.best[key] = Math.max(z.prev, z.score);
  addXP(Math.round(z.score / 8) + 5); bump('blitz', 1); bump('blitzBest', z.score, true); checkBadges(); save(); render();
}
function blitzEnd() {
  const z = V.z, miss = [...new Set(z.miss)];
  return `<div class="pan" style="text-align:center"><h1 class="ttl" style="color:var(--acc)">${z.score} points</h1>
   <p class="sub" style="margin-inline:auto">${z.right} of ${z.n} right, best combo ${z.best}. ${z.score > z.prev ? 'New personal best.' : 'Personal best: ' + z.prev + '.'}</p>
   <div class="row" style="justify-content:center;margin-top:14px"><button class="btn" data-act="blitz" data-src="${z.src}">Play again</button>${miss.length ? `<button class="btn alt" data-act="deck" data-k="ids:${miss.join(',')}">Study the ${miss.length} you missed</button>` : ''}<button class="btn alt" data-act="playhome">Back</button></div></div>`;
}
/* ---- match ---- */
function startMatch() {
  const ok = c => c.q.length < 30 && !c.q.endsWith('?');
  const objs = D.OBJ.filter(o => (CBYO[o.id] || []).filter(ok).length >= 6);
  if (!objs.length) { toast('Not enough cards yet'); return; }
  const o = objs[Math.random() * objs.length | 0], cs = pick((CBYO[o.id] || []).filter(ok), 6);
  const tiles = shuffle(cs.flatMap(c => [{t:'term', id:c.id, x:c.q}, {t:'def', id:c.id, x:c.a.length > 84 ? c.a.slice(0, 82) + '\u2026' : c.a}]));
  stopTimers(); V = {tab:'play', sub:'match', m:{o:o.id, tiles, sel:null, done:{}, miss:0, start:Date.now(), end:0, bad:null}};
  setHash('play'); render();
  TIMER = setInterval(() => { const el = $('#mtt'); if (el && V.m && !V.m.end) el.textContent = Math.floor((Date.now() - V.m.start) / 1000) + 's'; }, 500);
}
VIEWS['play:match'] = () => {
  const m = V.m;
  if (m.end) { const sec = Math.round((m.end - m.start) / 1000), stars = sec <= 40 && m.miss <= 2 ? 3 : sec <= 75 ? 2 : 1;
    return `<div class="pan" style="text-align:center"><h1 class="ttl" style="color:var(--acc)">Cleared in ${sec}s</h1><div class="stars">${starStr(stars)}</div><p class="sub" style="margin-inline:auto">${m.miss} wrong pair${m.miss === 1 ? '' : 's'}. Board: ${esc(m.o + ' ' + OB[m.o].t)}.</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn" data-act="match">New board</button><button class="btn alt" data-act="obj" data-id="${m.o}">Study ${esc(m.o)}</button><button class="btn alt" data-act="playhome">Back</button></div></div>`; }
  return `<div class="row" style="justify-content:space-between">${backBtn('Quit', 'playhome')}<span class="combo" id="mtt">0s</span></div><p class="muted" style="margin:0 0 10px">${esc(m.o + ' ' + OB[m.o].t)}: tap a term, then its meaning.</p>
  <div class="mgrid">${m.tiles.map((t, i) => `<button class="mt ${t.t === 'term' ? 'term' : ''} ${m.sel === i ? 'sel' : ''} ${m.done[t.id] ? 'done' : ''} ${m.bad && m.bad.includes(i) ? 'bad' : ''}" data-act="mt" data-i="${i}">${esc(t.x)}</button>`).join('')}</div>`;
};
function matchTap(i) {
  const m = V.m; if (!m || m.end) return; const t = m.tiles[i]; if (m.done[t.id]) return;
  m.bad = null;
  if (m.sel == null || m.tiles[m.sel].t === t.t) { m.sel = i; SFX.flip(); render(); return; }
  const a = m.tiles[m.sel];
  if (a.id === t.id) { m.done[t.id] = 1; SFX.ok(); buzz(8); m.sel = null;
    if (Object.keys(m.done).length === m.tiles.length / 2) { m.end = Date.now(); stopTimers(); const sec = Math.round((m.end - m.start) / 1000); if (!S.best.match || sec < S.best.match) S.best.match = sec; const stars = sec <= 40 && m.miss <= 2 ? 3 : sec <= 75 ? 2 : 1; addXP(20 + stars * 10); bump('match', 1); SFX.win(); checkBadges(); save(); } }
  else { m.miss++; m.bad = [m.sel, i]; m.sel = null; SFX.no(); buzz(25); }
  render();
}
/* ---- labs ---- */
VIEWS['play:labs'] = () => `${backBtn('Play', 'playhome')}<h1 class="ttl">Labs</h1><p class="sub">Performance-based practice. The real exam opens with a few of these, so get used to ordering, matching and sorting under pressure.</p>
  <div class="grid2 sec">${D.PBQS.map(p => `<button class="tile" data-act="lab" data-id="${p.id}" style="border-color:${DOMC[p.dom]}"><h3>${esc(p.title)}</h3><p>${esc(p.type === 'step' ? STEPT[p.step.t] || 'Hands-on' : LABT[p.type])}, ${esc(DOMN[p.dom])}${S.best['lab_' + p.id] ? ', best ' + S.best['lab_' + p.id] + '%' : ''}</p></button>`).join('')}</div>`;
function startLab(id) {
  const p = D.PBQS.find(x => x.id === id); if (!p) return;
  const L = {p, done:false};
  if (p.type === 'order') { L.order = shuffle(p.items.map((_, i) => i)); if (L.order.every((v, i) => v === i)) L.order.reverse(); }
  if (p.type === 'match') { L.sel = p.pairs.map(() => null); L.rights = shuffle(p.pairs.map((_, i) => i)); }
  if (p.type === 'cat') L.place = p.items.map(() => null);
  if (p.type === 'fill') L.vals = p.blanks.map(() => '');
  if (p.type === 'step') { L.s = p.step; L.st = initSt(p.step); }
  V = {tab:'play', sub:'lab', L}; render(); window.scrollTo(0, 0);
}
VIEWS['play:lab'] = () => {
  const L = V.L, p = L.p, dn = L.done; let body = '';
  if (p.type === 'step') return `${backBtn('Labs', 'labs')}${domTag(p.dom)}<h1 class="ttl" style="margin-top:8px">${esc(p.title)}</h1>${p.prompt ? `<p class="sub">${esc(p.prompt)}</p>` : ''}
    <div class="pan sec">${stepHead(null, L.s)}${stepBody(L.s, L.st)}${L.st.done ? `${stepExp(L.s, L.st)}<div class="exp"><b>${L.score}% correct.</b>${p.e ? ' ' + esc(p.e) : ''}</div><div class="row" style="margin-top:12px"><button class="btn sm" data-act="lab" data-id="${p.id}">Try again</button><button class="btn alt sm" data-act="labs">More labs</button></div>` : ''}</div>`;
  if (p.type === 'order') body = L.order.map((idx, pos) => `<div class="prow ${dn ? (idx === pos ? 'ok' : 'no') : ''}"><b style="font-family:var(--pix);font-size:24px;width:22px">${pos + 1}</b><span class="l">${esc(p.items[idx])}</span><button class="mv" data-act="mv" data-p="${pos}" data-d="-1" ${pos === 0 || dn ? 'disabled' : ''} aria-label="Move up">\u2191</button><button class="mv" data-act="mv" data-p="${pos}" data-d="1" ${pos === L.order.length - 1 || dn ? 'disabled' : ''} aria-label="Move down">\u2193</button></div>`).join('') + (dn ? `<div class="exp"><b>Correct order</b><ol>${p.items.map(x => '<li>' + esc(x) + '</li>').join('')}</ol></div>` : '');
  if (p.type === 'match') body = p.pairs.map((pr, ri) => `<div class="prow ${dn ? (L.sel[ri] === ri ? 'ok' : 'no') : ''}"><span class="l"><b>${esc(pr[0])}</b>${dn && L.sel[ri] !== ri ? `<br><span class="muted" style="font-size:14px">\u2192 ${esc(pr[1])}</span>` : ''}</span><select data-in="lsel" data-i="${ri}" ${dn ? 'disabled' : ''}><option value="">Choose\u2026</option>${L.rights.map(i => `<option value="${i}" ${L.sel[ri] === i ? 'selected' : ''}>${esc(p.pairs[i][1])}</option>`).join('')}</select></div>`).join('');
  if (p.type === 'cat') body = p.items.map((it, i) => { const ci = p.cats.indexOf(it[1]); return `<div class="prow ${dn ? (L.place[i] === ci ? 'ok' : 'no') : ''}"><span class="l"><b>${esc(it[0])}</b>${dn && L.place[i] !== ci ? `<br><span class="muted" style="font-size:14px">\u2192 ${esc(it[1])}</span>` : ''}</span><select data-in="lcat" data-i="${i}" ${dn ? 'disabled' : ''}><option value="">Group\u2026</option>${p.cats.map((c, k) => `<option value="${k}" ${L.place[i] === k ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`; }).join('');
  if (p.type === 'fill') body = p.blanks.map((b, i) => { const ok = b.accept.some(a => norm(a) === norm(L.vals[i])); return `<div class="prow ${dn ? (ok ? 'ok' : 'no') : ''}"><span class="l"><b>${esc(b.label)}</b>${dn && !ok ? `<br><span class="muted" style="font-size:14px">\u2192 <code>${esc(b.accept[0])}</code></span>` : ''}</span><input data-in="lfill" data-i="${i}" value="${esc(L.vals[i])}" ${dn ? 'disabled' : ''} placeholder="command" autocapitalize="off" autocorrect="off" spellcheck="false"></div>`; }).join('');
  return `${backBtn('Labs', 'labs')}${domTag(p.dom)}<h1 class="ttl" style="margin-top:8px">${esc(p.title)}</h1><p class="sub">${esc(p.prompt)}</p>
  <div class="pan sec">${body}${dn ? `<div class="exp"><b>${L.score}% correct.</b> ${esc(p.e)}</div><div class="row" style="margin-top:12px"><button class="btn sm" data-act="lab" data-id="${p.id}">Try again</button><button class="btn alt sm" data-act="labs">More labs</button></div>` : '<button class="btn wide sec" data-act="labcheck">Check answer</button>'}</div>`;
};
function labStep(score) {
  const L = V.L, p = L.p; L.st.done = true; L.done = true; L.score = Math.round(score * 100); L.st.ok = L.score === 100; if (!L.st.ok && L.score > 0) L.st.part = true;
  S.best['lab_' + p.id] = Math.max(S.best['lab_' + p.id] || 0, L.score);
  if (L.score === 100) { S.stats.perfectLab++; SFX.win(); } else SFX.ok();
  addXP(L.score === 100 ? 30 : 10); bump('lab', 1); checkBadges(); save(); render();
}
const LABT = {order:'Put in order', match:'Match pairs', cat:'Sort into groups', fill:'Type the command'};
const STEPT = {match:'Match connectors', seq:'Order the steps', label:'Label the parts', pick:'Pick the parts', tapline:'Read the output', rapid:'Speed round', cmd:'Type the command', choice:'Diagnose', order:'Put in order', multi:'Pick all that apply'};
function labCheck() {
  const L = V.L, p = L.p; let ok = 0, n = 0;
  if (p.type === 'order') { n = L.order.length; L.order.forEach((v, i) => { if (v === i) ok++; }); }
  if (p.type === 'match') { n = p.pairs.length; L.sel.forEach((v, i) => { if (v === i) ok++; }); }
  if (p.type === 'cat') { n = p.items.length; p.items.forEach((it, i) => { if (L.place[i] === p.cats.indexOf(it[1])) ok++; }); }
  if (p.type === 'fill') { n = p.blanks.length; p.blanks.forEach((b, i) => { if (b.accept.some(a => norm(a) === norm(L.vals[i]))) ok++; }); }
  L.done = true; L.score = pct(ok, n); S.best['lab_' + p.id] = Math.max(S.best['lab_' + p.id] || 0, L.score);
  if (L.score === 100) { S.stats.perfectLab++; SFX.win(); } else SFX.ok();
  addXP(L.score === 100 ? 30 : 10); bump('lab', 1); checkBadges(); save(); render();
}
/* ---- mock exam ---- */
function buildExam(n) {
  let ids = []; const pools = {}; D.DOMS.forEach(d => pools[d.id] = []);
  (D.EXQ && D.EXQ.length ? D.EXQ : D.QS).forEach(q => pools[q.d] && pools[q.d].push(q.id));
  const tw = D.DOMS.reduce((a, d) => a + d.w, 0);
  const raw = D.DOMS.map(d => n * d.w / tw), cnt = raw.map(Math.floor); let left = n - cnt.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - cnt[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { cnt[i]++; left--; } });
  /* questions never seen in a mock come first, then the ones seen longest ago, so a retake repeats as little as the pool allows */
  const seen = id => (S.qs[id] && S.qs[id].t) || 0;
  D.DOMS.forEach((d, k) => { const pl = shuffle(pools[d.id]).sort((a, b) => seen(a) - seen(b)); ids = ids.concat(pl.slice(0, cnt[k])); });
  return shuffle(ids.slice(0, n));
}
function startExam(mode) {
  const n = mode === 'quick' ? 20 : EX.n, ids = buildExam(n), secs = mode === 'quick' ? 20 * 60 : EX.minutes * 60;
  S.exam = {mode, ids, orders:ids.map(id => shuffle(Q[id].o.map((_, i) => i))), ans:{}, i:0, remain:secs, total:ids.length};
  save(); V = {tab:'play', sub:'exam'}; runExamTimer(); render(); window.scrollTo(0, 0);
}
function runExamTimer() { stopTimers(); TIMER = setInterval(() => { const ex = S.exam; if (!ex || V.sub !== 'exam') return stopTimers(); ex.remain--; const el = $('#ext'); if (el) { el.textContent = fmtT(ex.remain); if (ex.remain < 300) el.style.color = 'var(--bad)'; } if (ex.remain % 15 === 0) save(); if (ex.remain <= 0) finishExam(true); }, 1000); }
const fmtT = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
VIEWS['play:exam'] = () => {
  const ex = S.exam; if (!ex) return VIEWS.play();
  const q = Q[ex.ids[ex.i]], ord = ex.orders[ex.i], pk = ex.ans[ex.i], answered = Object.keys(ex.ans).length;
  return `<div class="row" style="justify-content:space-between"><b>Question ${ex.i + 1} of ${ex.total}</b><span class="combo" id="ext">${fmtT(ex.remain)}</span></div>${bar(answered / ex.total)}
  <div class="pan sec"><div class="q">${esc(q.q)}</div>${ord.map((oi, i) => `<button class="opt ${pk === i ? 'sel' : ''}" data-act="exans" data-i="${i}">${esc(q.o[oi])}</button>`).join('')}</div>
  <div class="row sec" style="justify-content:space-between"><button class="btn alt sm" data-act="exnav" data-d="-1" ${ex.i === 0 ? 'disabled' : ''}>\u2190 Previous</button><span class="muted">${answered}/${ex.total} answered</span>${ex.i < ex.total - 1 ? '<button class="btn alt sm" data-act="exnav" data-d="1">Next \u2192</button>' : '<button class="btn sm" data-act="exsubmit">Submit</button>'}</div>
  <div class="row sec" style="justify-content:center"><button class="btn alt sm" data-act="exsubmit">Submit exam</button><button class="btn alt sm" data-act="playhome">Pause and leave</button></div>`;
};
function finishExam(timedOut) {
  stopTimers(); const ex = S.exam; if (!ex) return;
  const by = {}; D.DOMS.forEach(d => by[d.id] = {c:0, t:0}); let ok = 0; const wrong = [];
  ex.ids.forEach((id, i) => { const q = Q[id]; if (!q) return; by[q.d].t++; const good = ex.ans[i] != null && ex.orders[i][ex.ans[i]] === q.a; recordQ(id, good); if (good) { ok++; by[q.d].c++; } else wrong.push(id); });
  const scaled = Math.round(EX.lo + (EX.hi - EX.lo) * ok / ex.total);
  const e = {ts:Date.now(), date:dayStr(dayNum()), mode:ex.mode, scaled, correct:ok, total:ex.total, by, timedOut:!!timedOut, wrong};
  S.exams.unshift(e); S.exams = S.exams.slice(0, 25); S.exam = null;
  addXP(ok * 2); if (scaled >= EX.pass_) SFX.win(); checkBadges(); save();
  V = {tab:'play', sub:'result', r:e}; render(); window.scrollTo(0, 0);
}
VIEWS['play:result'] = () => {
  const r = V.r, pass = r.scaled >= EX.pass_;
  return `<h1 class="ttl" style="color:${pass ? 'var(--good)' : 'var(--bad)'}">${r.scaled} / ${EX.hi}</h1>
  <p class="sub">${pass ? 'Above the ' + EX.pass_ + ' pass line.' : 'Below the ' + EX.pass_ + ' pass line. Drill your weakest domain below, then retake.'} ${r.correct} of ${r.total} correct${r.timedOut ? ', time ran out' : ''}. This is an estimate: the real exam weights questions differently.</p>
  <div class="pan sec">${Object.keys(r.by).filter(d => r.by[d].t).map(d => `<div style="margin:10px 0"><div class="row" style="justify-content:space-between"><span>${esc(DOMN[d])}</span><span class="muted">${r.by[d].c}/${r.by[d].t}</span></div>${bar(r.by[d].c / r.by[d].t, DOMC[d])}</div>`).join('')}</div>
  <div class="row sec"><button class="btn" data-act="playhome">Back to Play</button>${r.wrong && r.wrong.length ? `<button class="btn alt" data-act="drillids" data-ids="${r.wrong.join(',')}">Drill the ${r.wrong.length} you missed</button>` : ''}</div>`;
};

/* ============ ME ============ */
VIEWS.me = () => {
  const l = lvl(S.xp), acc = qAcc(), ms = missedIds();
  return `<div class="pan"><div class="row" style="flex-wrap:nowrap">${portrait('Eli')}<div><h1 class="ttl" style="color:var(--acc)">LV ${l.L} ${esc(rank(l.L))}</h1><p class="muted" style="margin:4px 0 8px"><span data-count="${l.into}" data-ck="meinto">${l.into}</span> / ${l.need} XP to level ${l.L + 1}. Next rank: ${esc((RANKS.find(r => r[0] > l.L) || ['', 'max'])[1])}</p>${bar(l.into / l.need)}</div></div></div>
  <div class="row sec" style="gap:20px"><div><div class="big">${storyCount()}/${ORDER.length}</div><span class="muted">story</span></div><div><div class="big">${S.stats.reviews}</div><span class="muted">reviews</span></div><div><div class="big">${masteredCount()}</div><span class="muted">mastered</span></div><div><div class="big">${acc == null ? '\u2013' : acc + '%'}</div><span class="muted">question accuracy</span></div><div><div class="big">${streakNow()}</div><span class="muted">day streak</span></div></div>
  <h2>Readiness by domain</h2><div class="pan">${D.DOMS.map(d => { const a = qAcc(q => q.d === d.id); return `<div style="margin:8px 0"><div class="row" style="justify-content:space-between"><span>${esc(d.t)} (${d.w}%)</span><span class="muted">${Math.round(domM(d.id) * 100)}% mastered${a == null ? '' : ', ' + a + '% right'}</span></div>${bar(domM(d.id), DOMC[d.id])}</div>`; }).join('')}</div>
  <h2>Badges</h2><div class="row" style="gap:10px">${BADGES.map(b => badgeSvg(b, !!S.badges[b[0]])).join('')}</div>
  <h2>Questions to review</h2>${ms.length ? `<div class="row"><button class="btn sm" data-act="missed">Retry all ${ms.length}</button></div>` : ''}
  <div style="display:grid;gap:8px;margin-top:10px">${ms.slice(0, 30).map(id => { const q = Q[id]; return `<div class="pan" style="padding:10px 12px"><div><b>${esc(q.q)}</b></div><div style="margin-top:4px"><span style="color:var(--good);font-weight:700">Answer:</span> ${esc(q.o[q.a])}</div><div class="muted" style="font-size:15px">${esc(q.e)}</div><div class="row" style="margin-top:6px"><button class="btn alt sm" data-act="q2card" data-id="${esc(id)}">Save as card</button>${objTag(q.ob)}</div></div>`; }).join('') || '<div class="empty">Nothing yet. Questions you get wrong in missions, drills, bosses and exams collect here.</div>'}</div>
  ${S.exams.length ? `<h2>Mock exam history</h2><div style="display:grid;gap:6px">${S.exams.slice(0, 8).map(e => `<div class="pan" style="padding:10px 12px"><div class="row" style="justify-content:space-between"><b style="color:${e.scaled >= EX.pass_ ? 'var(--good)' : 'var(--bad)'}">${e.scaled}</b><span class="muted">${esc(e.date)}, ${e.mode === 'full' ? 'full' : 'quick'}, ${e.correct}/${e.total}</span></div></div>`).join('')}</div>` : ''}
  <div class="row sec"><button class="btn alt" data-act="tab" data-t="settings">Settings and resets</button></div>
  <p class="muted" style="font-size:13px;margin-top:20px">${esc(P.meta.title)}. Study content for the ${esc(EX.name)} (${esc(EX.code)}) objectives: ${D.CARDS.length} cards, ${D.QS.length} questions, ${D.PBQS.length} labs.</p>${legalFoot()}`;
};

const segA = (k, opts) => `<div class="seg">${opts.map(o => `<button data-act="aud" data-k="${k}" data-v="${o[0]}" aria-pressed="${String(AUP[k]) === String(o[0])}">${esc(o[1])}</button>`).join('')}</div>`;
const segS = (k, opts) => `<div class="seg">${opts.map(o => `<button data-act="set" data-k="${k}" data-v="${o[0]}" aria-pressed="${+S.set[k] === +o[0]}">${esc(o[1])}</button>`).join('')}</div>`;
VIEWS.settings = () => {
  const cl = CAMP ? CAMP.label + ' (' + CAMP.code + ')' : EX.code;
  return `<h1 class="ttl">Settings</h1>
  <h2>Sound</h2><div class="pan">
   <label class="lb">Sound</label>${segA('mute', [[0, 'On'], [1, 'Muted']])}
   <label class="lb" for="volr">Volume <span class="muted" id="o_vol">${AUP.vol}%</span></label><input type="range" class="rng" id="volr" min="0" max="100" step="5" value="${AUP.vol}" data-in="vol">
   <label class="lb">Sound effects</label>${segA('sfx', [[1, 'On'], [0, 'Off']])}
   <p class="muted hintp">A chime when you’re right, a low thunk when you’re wrong, key clicks in the terminal.</p>
   <label class="lb">Boss fight music</label>${segA('music', [[1, 'On'], [0, 'Off']])}
   <label class="lb">Background sound</label>${segA('amb', [['off', 'Off'], ['hum', 'Office hum'], ['rain', 'Rain'], ['lofi', 'Lo-fi']])}
   <p class="muted hintp">Plays quietly while you study. No lyrics, so it won’t compete with what you’re reading.</p>
   <label class="lb" for="ambr">Background volume <span class="muted" id="o_ambVol">${AUP.ambVol}%</span></label><input type="range" class="rng" id="ambr" min="0" max="100" step="5" value="${AUP.ambVol}" data-in="ambVol">
   <label class="lb">Phone buzzes</label>${segA('haptic', [[1, 'On'], [0, 'Off']])}
   <p class="muted hintp">Works on Android. iPhones don’t let web apps buzz.</p></div>
  <h2>Study</h2><div class="pan">
   <label class="lb" for="exd">Exam date</label><input class="inp" type="date" id="exd" data-in="exd" value="${esc(S.set.exam)}">
   <label class="lb">Daily XP goal</label>${segS('goal', [[100, '100'], [200, '200'], [300, '300'], [500, '500']])}
   <label class="lb">New cards per day</label>${segS('newPerDay', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}
   <label class="lb">Card direction</label>${segS('reverse', [[0, 'Term first'], [1, 'Meaning first']])}</div>
  <h2>Your data</h2><div class="pan">
   <p class="muted" style="font-size:14px;margin:0">${SYNC === 'cloud' ? 'Progress is saved to your Claude account and syncs between your devices.' : 'Progress is saved in this browser. It syncs between devices when you open the app signed in to Claude.'}</p>
   <div class="row" style="margin-top:10px"><button class="btn alt sm" data-act="backup">Copy backup code</button><button class="btn alt sm" data-act="restore">Restore from code</button></div>
   <div style="margin-top:12px"><claude-share></claude-share></div></div>
  <h2>Reset</h2><p class="muted" style="margin:-4px 0 10px;font-size:14px">Each reset only affects ${esc(cl)} and asks you to confirm first.</p>
  <div class="list">${Object.keys(RESETS).map(k => `<div class="lrow rsrow"><span class="lt"><b>${esc(RESETS[k].t)}</b><small>${esc(RESETS[k].d)}</small></span><button class="btn alt sm ${k === 'all' ? 'dz' : ''}" data-act="rsask" data-k="${k}">Reset</button></div>`).join('')}</div>
  <div class="row sec"><button class="btn alt" data-act="tab" data-t="about">About and privacy policy</button></div>
  ${legalFoot()}`;
};

/* ============ about + privacy ============
   The privacy policy below is also published as privacy.html (the address for a store listing).
   Keep the two in sync: change one, change the other, and update the effective date. */
const NOT_CC = 'Bedrock is an independent study game. It isn’t affiliated with, endorsed by or sponsored by CompTIA. CompTIA and A+ are trademarks of CompTIA, Inc.';
const legalFoot = () => `<p class="muted" style="font-size:13px;margin-top:20px">${esc(NOT_CC)} <button class="lk" data-act="tab" data-t="about">About and privacy</button></p>`;
const PRIVACY = {date:'December 15, 2026', secs:[
  ['The short version', ['Bedrock doesn’t collect, sell or share personal information. There are no accounts, ads, analytics or tracking. Your progress stays on your device.']],
  ['What Bedrock saves on your device', [
    'Your study progress: XP and level, flashcard review schedule, practice and mock exam results, story progress, badges, and any cards or questions you write yourself.',
    'Your settings, such as exam date, daily goal, sound and which campaign you last played.',
    'This is kept in your browser’s local storage on your device, separately for Core 1 and Core 2. It isn’t sent to the developer or anyone else.',
    'To work offline, Bedrock also keeps a copy of its own app files on your device.']],
  ['What Bedrock doesn’t do', [
    'No sign-in, accounts or cookies.',
    'No analytics, advertising or tracking of any kind.',
    'No access to your location, contacts, camera, microphone or files.',
    'The app only loads its own files from the site it comes from. Its security settings block connections to any other server.']],
  ['Backup codes', ['Copy backup code puts your progress on your clipboard as text, so you can move it to another device. It only goes where you paste it.']],
  ['Hosting', ['The web version is hosted on GitHub Pages. When your device downloads the app’s files, GitHub, like any web host, may record technical details such as your IP address. GitHub’s privacy statement covers that.']],
  ['Using Bedrock inside Claude', ['If you open Bedrock as an artifact in Claude (claude.ai), it can sync your progress to your Claude account, and the AI tutor sends the card, question or objective you ask about (and the answer you picked) to Claude to write an explanation. That data is handled under Anthropic’s privacy policy at https://www.anthropic.com/legal/privacy. Other versions of Bedrock don’t do this.']],
  ['Deleting your data', ['Settings > Reset clears progress for one campaign. Clearing this site’s data in your browser, or uninstalling the app, removes everything Bedrock saved.']],
  ['Children', ['Bedrock doesn’t collect personal information from anyone, including children.']],
  ['Changes', ['If this policy changes, the new version will be posted here with a new effective date.']],
  ['Contact', ['Questions about this policy: open an issue at https://github.com/devnumber9-coder/bedrock-study/issues']]]};
const linkify = s => esc(s).replace(/https:\/\/[\w.\/-]+[\w\/]/g, u => `<a href="${u}" target="_blank" rel="noopener" style="color:var(--info);word-break:break-all">${u}</a>`);
VIEWS.about = () => `${backBtn('Settings', 'tab', 'data-t="settings"')}<h1 class="ttl">About Bedrock</h1>
  <p class="sub">${esc(P.meta.title)} is a story-driven study game for the A+ Core 1 (220-1201) and Core 2 (220-1202) exams. You learn by working tickets, typing real commands and beating boss fights, with flashcards, notes, drills, labs and mock exams alongside.</p>
  <div class="pan sec"><h3 style="color:var(--acc)">Not affiliated with CompTIA</h3><p style="margin:6px 0 0">${esc(NOT_CC)}</p>
   <p class="muted" style="margin:8px 0 0;font-size:15px">The questions are written for this app. They aren’t real exam questions, and mock exam scores are only an estimate of how you might do.</p></div>
  <div class="pan sec"><h3 style="color:var(--acc)">Credits</h3><p class="muted" style="margin:6px 0 0;font-size:15px">Fonts: IBM Plex Sans, IBM Plex Mono and VT323, used under the SIL Open Font License. Sounds and music are generated in the app.</p></div>
  <h2 id="privacy">Privacy policy</h2><p class="muted" style="margin:-4px 0 10px;font-size:14px">Effective ${esc(PRIVACY.date)}. Also available as a <a href="privacy.html" target="_blank" rel="noopener" style="color:var(--info)">web page</a>.</p>
  <div class="pan">${PRIVACY.secs.map((s, i) => `<h3 style="color:var(--acc);${i ? 'margin-top:16px' : ''}">${esc(s[0])}</h3>${s[1].length > 1 ? `<ul style="margin:6px 0 0;padding-left:20px">${s[1].map(t => `<li style="margin:4px 0">${linkify(t)}</li>`).join('')}</ul>` : `<p style="margin:6px 0 0">${linkify(s[1][0])}</p>`}`).join('')}</div>`;


/* ============ sheets: AI, confirm, backup ============ */
let CUR_AI = null;

const RESETS = {
  cards:{t:'Reset flashcards', d:'Clears your card history, so every card starts as new again. Cards you made yourself stay.', btn:'Reset flashcards'},
  tests:{t:'Reset test results', d:'Clears mock exam scores, question history, missed questions and accuracy.', btn:'Reset test results'},
  story:{t:'Reset story', d:'Clears missions, stars and bosses beaten so you can play the story from the start. XP and level stay.', btn:'Reset story'},
  all:{t:'Reset whole game', d:'Clears everything in this campaign: XP, level, story, cards, test results, badges and streak. Your own cards and settings stay.', btn:'Reset everything'}};
function doReset(k) {
  const now = Date.now(); S.rst = Object.assign({}, S.rst, {[k]:now});
  if (k === 'cards') { S.srs = {}; S.stats.reviews = 0; S.stats.comboBest = 0; S.day.newDone = 0; S.day.cards = 0; }
  if (k === 'tests') { S.qs = {}; S.exams = []; S.exam = null; S.day.qc = 0; }
  if (k === 'story') { S.story = {}; S.bosses = {}; }
  if (k === 'all') { const keep = {custom:S.custom, cq:S.cq, set:S.set, rst:S.rst}; S = Object.assign(DEF(), keep); }
  index(); save(); clearTimeout(syncT); pushSync();
}
function sheet(html) { closeSheet(); const v = document.createElement('div'); v.className = 'veil'; v.id = 'veil'; v.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`; v.addEventListener('click', e => { if (e.target === v) closeSheet(); }); document.body.appendChild(v); return v; }
function closeSheet() { const v = $('#veil'); if (v) v.remove(); if (CUR_AI) { try { CUR_AI.abort(); } catch (e) {} CUR_AI = null; } }
const tutor = () => `You are a friendly, precise ${EX.name} (${EX.code}) exam tutor. Write plain text only: no markdown headings, no asterisks, no bold. Use short paragraphs and simple dashes for lists. Be accurate; if the study material shown has an error, say so politely.`;
async function askAI(kind, id) {
  if (!AI) return;
  let title = 'Tutor', prompt = '';
  if (kind === 'card') { const c = CARD[id]; title = c.q; prompt = `${tutor()}\n\nExplain this flashcard to a student in under 140 words: what it is in plain words, the kind of exam scenario where it shows up, and a one-line memory hook.\n\nFront: ${c.q}\nBack: ${c.a}\nObjective: ${c.o} ${(OB[c.o] || {}).t || ''}`; }
  if (kind === 'q') { const [qid, chosen] = id.split('|'); const q = Q[qid]; title = 'Why that answer?'; prompt = `${tutor()}\n\nA student answered this practice question. In under 160 words, explain why the correct answer is right${+chosen !== q.a ? ' and why their choice is wrong' : ''}, then give a memory hook.\n\nQuestion: ${q.q}\nOptions: ${q.o.map((o, i) => (i + 1) + ') ' + o).join(' | ')}\nCorrect: ${q.o[q.a]}\nStudent chose: ${q.o[+chosen]}\nNotes: ${q.e}`; }
  if (kind === 'step') { const [mid, si] = id.split('|'); const s = NODE[mid].steps[+si]; title = 'Explain more'; const ans = stepAnswerText(s); prompt = `${tutor()}\n\nA student just did this scenario step in a study game. In under 160 words, explain the concept behind it and how it shows up on the real exam, then give a memory hook.\n\nTask: ${s.q}${s.need ? ' Requirements: ' + s.need.join('; ') : ''}\nCorrect answer: ${ans}\nNotes: ${s.why}`; }
  if (kind === 'obj') { const o = OB[id]; title = o.id + ' ' + o.t; prompt = `${tutor()}\n\nTeach objective ${o.id} (${o.full}) to a beginner in under 220 words. Use one quick real-world help desk example and finish with the two facts most likely to be tested.\n\nStudy notes:\n- ${o.pts.join('\n- ')}`; }
  const v = sheet(`<div class="row" style="justify-content:space-between"><h3 style="color:var(--acc)">${esc(title.length > 60 ? title.slice(0, 60) + '\u2026' : title)}</h3><button class="btn alt sm" data-act="close">Close</button></div><div class="ai sec" id="aiout">Thinking\u2026</div><p class="muted" style="font-size:13px;margin-top:14px">Written by Claude. Check anything surprising against the notes.</p>`);
  const out = v.querySelector('#aiout'); const ctl = new AbortController(); CUR_AI = ctl;
  try { const r = await AI(prompt, {signal:ctl.signal, onText:({text}) => { out.textContent = text; }}); if (r && r.text) out.textContent = r.text; S.stats.ai++; checkBadges(); save(); }
  catch (e) { if (e && e.code === 'not_granted') { AI = null; out.textContent = 'The tutor isn\u2019t available here.'; } else if (e && e.code === 'rate_limited') out.textContent = 'The tutor is busy. Try again in a minute.'; else if (!(e && e.name === 'AbortError')) out.textContent = 'The tutor couldn\u2019t answer this time. Try again.'; }
}
async function genQs(oid) {
  if (!AI) return; const o = OB[oid];
  const v = sheet(`<h3 style="color:var(--acc)">Writing 5 new questions for ${esc(o.id)}\u2026</h3><p class="muted sec" id="genmsg">This takes a few seconds.</p><button class="btn alt sm" data-act="close">Cancel</button>`);
  const prompt = `${tutor()}\n\nWrite 5 new scenario-based multiple-choice questions for ${EX.code} objective ${o.id}: ${o.full}. Match real exam style ("A technician...", "Which is the BEST..."). Each has exactly 4 options of similar length and one correct answer; never make the correct option the longest one. Base them on these notes:\n- ${o.pts.join('\n- ')}\n\nReturn only JSON in this shape: {"questions":[{"q":"question text","options":["A","B","C","D"],"answer":0,"explanation":"one or two sentences"}]}`;
  const ctl = new AbortController(); CUR_AI = ctl;
  try {
    let val = null;
    try { val = AI.json ? await AI.json(prompt, {signal:ctl.signal}) : null; } catch (e) { if (e && (e.code === 'not_granted' || e.code === 'rate_limited' || e.name === 'AbortError')) throw e; }
    if (!val) { const r = await AI(prompt, {signal:ctl.signal}); const t = r.text || ''; val = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); }
    const list = (val && val.questions || []).filter(x => x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length === 4 && x.options.every(s => typeof s === 'string') && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < 4);
    if (!list.length) throw new Error('empty');
    const qs = list.slice(0, 5).map(x => ({id:'g' + hash(x.q), q:x.q, o:x.options, a:x.answer, e:String(x.explanation || ''), d:o.dom, ob:o.id, gen:1}));
    S.cq = S.cq.filter(c => !qs.some(n => n.id === c.id)).concat(qs).slice(-300); S.stats.ai++; index(); checkBadges(); save(); CUR_AI = null; closeSheet();
    toast('5 questions added to your bank');
    startDrill(qs.map(x => x.id), o.id + ' new questions', {tab:'learn', sub:'obj', oid:o.id});
  } catch (e) { const m = v.querySelector('#genmsg'); if (!m) return; m.textContent = e && e.code === 'rate_limited' ? 'The tutor is busy. Try again in a minute.' : e && e.code === 'not_granted' ? 'The tutor isn\u2019t available here.' : 'Couldn\u2019t write questions this time. Try again.'; }
}

/* ============ actions ============ */
const ACT = {
  daily:() => startDeck('daily', 'Daily run'),
  more:() => { S.day.newDone = Math.max(0, S.day.newDone - 10); save(); startDeck('daily', 'Daily run'); },
  deck:d => startDeck(d.k),
  flip:() => flip(),
  rate:(d, el, e) => rate(+d.r, e.clientX || null, e.clientY || null),
  endsession:() => { const b = V.s && V.s.back; save(); if (b) { V = Object.assign({}, b); setHash(b.tab); render(); } else goTab('cards'); },
  set:d => { S.set[d.k] = +d.v; save(); render(); },
  obj:d => { stopTimers(); V = {tab:'learn', sub:'obj', oid:d.id}; setHash('learn'); render(); window.scrollTo(0, 0); },
  learnhome:() => go(null), look:() => go('look'),
  lf:d => { V.f = d.k; render(); },
  my:() => { V = {tab:'learn', sub:'my'}; setHash('learn'); render(); },
  addcard:() => { V = {tab:'learn', sub:'add'}; setHash('learn'); render(); },
  editcard:d => { V = {tab:'learn', sub:'add', edit:d.id}; render(); },
  delcard:d => { S.custom = S.custom.filter(c => c.id !== d.id); delete S.srs[d.id]; index(); save(); render(); toast('Card deleted'); },
  q2card:d => { const q = Q[d.id]; stopTimers(); V = {tab:'learn', sub:'add', pre:{q:q.q, a:q.o[q.a] + (q.e ? ' \u2014 ' + q.e : ''), o:q.ob}}; setHash('learn'); render(); window.scrollTo(0, 0); },
  read:(d, el) => { S.read[d.id] = Date.now(); const r = el.getBoundingClientRect(); addXP(15, r.left + r.width / 2, r.top); bump('read', 1); checkBadges(); save(); render(); },
  drillobj:d => startDrill(questionPool(q => q.ob === d.id, 20), d.id + ' ' + OB[d.id].t, {tab:'learn', sub:'obj', oid:d.id}),
  drills:() => go('drills'), playhome:() => goTab('play'), labs:() => go('labs'),
  drilldom:d => startDrill(questionPool(q => q.d === d.id, 20), DOMN[d.id], {tab:'play', sub:'drills'}),
  drillmix:() => startDrill(questionPool(() => true, 25), 'Mixed bag', {tab:'play', sub:'drills'}),
  drillids:d => startDrill(d.ids.split(',').filter(id => Q[id]), 'Exam misses', {tab:'play', sub:null}),
  weakgo:() => startDrill(questionPool(q => !!q.wk, 30), 'Practice test misses', {tab:'play', sub:null}),
  missed:() => { V.tab = 'play'; setHash('play'); startDrill(shuffle(missedIds()).slice(0, 30), 'Retry misses', {tab:'play', sub:null}); },
  drillback:() => { const b = V.d.back; V = Object.assign({}, b); setHash(b.tab); render(); },
  ans:(d, el) => V.sub === 'blitz' ? blitzAns(+d.i) : answer(+d.i, el),
  qnext:() => qnext(),
  bossgo:d => startBoss(d.id, false),
  blitz:d => startBlitz(d.src || 'all'),
  match:() => startMatch(),
  mt:d => matchTap(+d.i),
  lab:d => startLab(d.id), labcheck:() => labCheck(),
  mv:d => { const a = V.L.order, p = +d.p, n = p + +d.d; if (n < 0 || n >= a.length) return; [a[p], a[n]] = [a[n], a[p]]; render(); },
  exam:d => { if (S.exam) { V = {tab:'play', sub:'exam'}; runExamTimer(); render(); return; } startExam(d.m); },
  examresume:() => { V = {tab:'play', sub:'exam'}; runExamTimer(); render(); },
  examdrop:() => { S.exam = null; save(); render(); },
  exans:d => { S.exam.ans[S.exam.i] = +d.i; save(); render(); },
  exnav:d => { const ex = S.exam; ex.i = Math.max(0, Math.min(ex.total - 1, ex.i + +d.d)); render(); window.scrollTo(0, 0); },
  exsubmit:() => { const un = S.exam.total - Object.keys(S.exam.ans).length; if (un > 0) { sheet(`<h3 style="color:var(--acc)">${un} unanswered</h3><p class="sub">Unanswered questions count as wrong.</p><div class="row sec"><button class="btn" data-act="exfinal">Submit anyway</button><button class="btn alt" data-act="close">Keep going</button></div>`); return; } finishExam(false); },
  exfinal:() => { closeSheet(); finishExam(false); },
  ai:d => askAI(d.k, d.id), gen:d => genQs(d.id), close:() => closeSheet(),
  /* campaigns */
  camp:d => { closeSheet(); switchCampaign(d.id); },
  campsheet:() => sheet(`<div class="row" style="justify-content:space-between"><h3>Choose a campaign</h3><button class="btn alt sm" data-act="close">Close</button></div><p class="muted" style="font-size:14px;margin:6px 0 12px">Each campaign keeps its own progress.</p>${campBar()}`),
  tab:d => goTab(d.t), actsel:d => { V.act = +d.n; render(); },
  todaylab:d => { stopTimers(); V = {tab:'play', sub:null}; setHash('play'); startLab(d.id); }, campgo:d => { closeSheet(); confirmSwitch = true; switchCampaign(d.id).finally(() => { confirmSwitch = false; }); },
  /* hardware / network step types */
  sxcheck:() => sxCheck(), bnext:() => bossNext(),
  mxl:d => { const st = (SC() || {}).st; if (!st || st.done) return; const i = +d.i; if (st.asg[i] != null && st.cur !== i) { delete st.asg[i]; } st.cur = i; SFX.blip(); render(); },
  mxr:d => { const c = SC(); if (!c || c.st.done || c.st.cur == null) return; const st = c.st, r = +d.i; Object.keys(st.asg).forEach(l => { if (st.asg[l] === r) delete st.asg[l]; }); st.asg[st.cur] = r; st.cur = st.left.find(l => st.asg[l] == null); if (st.cur === undefined) st.cur = null; SFX.blip(); render(); },
  mxreset:() => { const st = (SC() || {}).st; if (!st || st.done) return; st.asg = {}; st.cur = null; render(); },
  sqin:d => { const st = (SC() || {}).st; if (!st || st.done || st.seq.includes(+d.i)) return; st.seq.push(+d.i); SFX.blip(); render(); },
  sqout:d => { const st = (SC() || {}).st; if (!st || st.done) return; st.seq.splice(+d.p, 1); render(); },
  sqreset:() => { const st = (SC() || {}).st; if (!st || st.done) return; st.seq = []; render(); },
  lbspot:d => { const st = (SC() || {}).st; if (!st || st.done) return; st.cur = +d.i; SFX.blip(); render(); },
  lbchip:d => { const c = SC(); if (!c || c.st.done) return; const st = c.st, v = /^x/.test(d.c) ? d.c : +d.c; Object.keys(st.asg).forEach(k => { if (String(st.asg[k]) === String(v)) delete st.asg[k]; }); st.asg[st.cur] = v;
    const nx = c.s.spots.findIndex((_, i) => st.asg[i] == null); if (nx >= 0) st.cur = nx; SFX.blip(); render(); },
  pkopt:d => { const st = (SC() || {}).st; if (!st || st.done) return; st.sel[+d.k] = +d.oi; SFX.blip(); render(); },
  tlpick:d => { const st = (SC() || {}).st; if (!st || st.done) return; st.pick = +d.i; SFX.blip(); render(); },
  rpgo:() => { const st = (SC() || {}).st; if (!st || st.done) return; st.go = true; render(); },
  rpans:d => rapidAns(+d.i),
  /* story */
  storyhome:() => { stopTimers(); V = {tab:'base', sub:null, act:V.act}; setHash('base'); render(); window.scrollTo(0, 0); }, storymap:() => { stopTimers(); V = {tab:'base', sub:'map'}; setHash('base'); render(); window.scrollTo(0, 0); },
  mission:d => startMission(d.id),
  snextline:() => { V.ms.li++; SFX.blip(); render(); },
  sskip:() => { V.ms.li = NODE[V.ms.id].brief.length; render(); },
  sstart:() => { V.ms.phase = 'step'; V.ms.i = 0; initStep(V.ms); render(); window.scrollTo(0, 0); },
  sboss:d => startBoss(d.id || V.ms.id, true),
  sans:(d, el) => sAnswer(+d.i, el),
  smul:d => { const st = V.ms.st; if (st.done) return; st.sel[d.oi] = !st.sel[d.oi]; SFX.blip(); render(); },
  smv:d => { const a = V.ms.st.ord, p = +d.p, n = p + +d.d; if (n < 0 || n >= a.length) return; [a[p], a[n]] = [a[n], a[p]]; render(); },
  scheck:() => sCheck(), srun:() => sRun(), sreveal:() => sReveal(), snext:() => sNext(),
  cans:(d, el) => cAnswer(+d.i, el), cnext:() => cNext(),
  backup:async () => { const code = JSON.stringify(S); try { await navigator.clipboard.writeText(code); toast('Backup copied. Paste it somewhere safe.'); } catch (e) { sheet(`<h3 style="color:var(--acc)">Backup code</h3><p class="sub">Copy all of this text and keep it somewhere safe.</p><textarea class="inp sec" style="min-height:160px" readonly>${esc(code)}</textarea><button class="btn alt sm sec" data-act="close">Close</button>`); } },
  restore:() => sheet(`<h3 style="color:var(--acc)">Restore from code</h3><p class="sub">Paste a backup code. It merges with your current progress.</p><textarea class="inp sec" id="rcode" style="min-height:140px"></textarea><div class="row sec"><button class="btn" data-act="restorego">Restore</button><button class="btn alt" data-act="close">Cancel</button></div>`),
  restorego:() => { try { const o = fix(JSON.parse($('#rcode').value)); S = mergeState(S, o); S.upd = Date.now(); index(); save(); closeSheet(); render(); toast('Progress restored'); } catch (e) { toast('That code didn\u2019t work. Check you copied all of it.'); } },
  rsask:d => { const r = RESETS[d.k], cl = CAMP ? CAMP.label + ' (' + CAMP.code + ')' : EX.code;
    sheet(`<h3 style="color:var(--bad)">${esc(r.t)}?</h3><p class="sub">${esc(r.d)} This only affects ${esc(cl)}. It can\u2019t be undone.</p>
      ${d.k === 'all' ? `<label class="lb" for="rsconf">Type RESET to confirm</label><input class="inp" id="rsconf" autocomplete="off" autocapitalize="characters" spellcheck="false" data-in="rsconf">` : ''}
      <div class="row sec"><button class="btn danger" data-act="rsgo" data-k="${d.k}" ${d.k === 'all' ? 'disabled id="rsbtn"' : ''}>${esc(r.btn)}</button><button class="btn alt" data-act="close">Cancel</button></div>`); },
  rsgo:d => { if (d.k === 'all' && ($('#rsconf') || {}).value.trim().toUpperCase() !== 'RESET') return; doReset(d.k); closeSheet(); render(); toast({cards:'Flashcards reset', tests:'Test results reset', story:'Story reset', all:'Game reset'}[d.k]); },
  aud:d => { const v = d.v; setAud(d.k, /^\d+$/.test(v) ? +v : v); render(); },
  mute:() => { setAud('mute', AUP.mute ? 0 : 1); toast(AUP.mute ? 'Sound off' : 'Sound on'); render(); },
  reset:() => sheet(`<h3 style="color:var(--bad)">Reset all progress?</h3><p class="sub">This clears XP, story progress, card history, badges and exam scores everywhere, including synced devices. Your own cards stay.</p><div class="row sec"><button class="btn" style="background:var(--bad);color:#fff;box-shadow:none" data-act="resetgo">Reset everything</button><button class="btn alt" data-act="close">Cancel</button></div>`),
  resetgo:() => { const keep = {custom:S.custom, cq:S.cq, set:S.set}; S = Object.assign(DEF(), keep); save(); closeSheet(); render(); toast('Progress reset'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) { const fn = ACT[b.dataset.act]; if (fn) { e.preventDefault(); fn(b.dataset, b, e); } return; }
  const t = e.target.closest('[data-tab]'); if (t) goTab(t.dataset.tab);
});
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.in;
  if (e.target.id === 'cmdin' && V.ms && V.ms.st) V.ms.st.val = e.target.value;
  if (e.target.closest && e.target.closest('.term')) SFX.key();
  if (k === 'vol' || k === 'ambVol') { setAud(k, +e.target.value); const o = $('#o_' + k); if (o) o.textContent = e.target.value + '%'; return; }
  if (!k) return;
  if (k === 'look') { V.q = e.target.value; $('#lookres').innerHTML = lookRes(); }
  if (k === 'lfill') V.L.vals[+e.target.dataset.i] = e.target.value;
  if (k === 'rsconf') { const b = $('#rsbtn'); if (b) b.disabled = e.target.value.trim().toUpperCase() !== 'RESET'; }
  if (k === 'exd') { if (parseDay(e.target.value) != null) { S.set.exam = e.target.value; save(); hud(); } }
});
document.addEventListener('change', e => {
  const k = e.target.dataset && e.target.dataset.in; if (!k) return;
  const v = e.target.value === '' ? null : +e.target.value;
  if (k === 'lsel') V.L.sel[+e.target.dataset.i] = v;
  if (k === 'lcat') V.L.place[+e.target.dataset.i] = v;
});
document.addEventListener('submit', e => {
  if (e.target.id === 'cmdform') { e.preventDefault(); sRun(); return; }
  if (e.target.id !== 'cardform') return; e.preventDefault();
  const q = $('#cf_q').value.trim(), a = $('#cf_a').value.trim(), o = $('#cf_o').value; if (!q || !a) return;
  if (V.edit) { const c = S.custom.find(x => x.id === V.edit); if (c) { c.q = q; c.a = a; c.o = o; } toast('Card saved'); }
  else { S.custom.push({id:'m' + hash(q + Date.now()), q, a, o, d:OB[o].dom, k:'my'}); toast('Card added to your deck'); }
  index(); checkBadges(); save(); V = {tab:'learn', sub:'my'}; render();
});

/* ============ boot ============ */
function applyPack() {
  const th = P.theme || {}, root = document.documentElement;
  for (const k in th.vars || {}) root.style.setProperty(k, th.vars[k]);
  const fl = $('#fontcss'); if (th.fonts && fl && !fl.dataset.local) fl.href = 'https://fonts.googleapis.com/css2?' + th.fonts + '&display=swap';
  document.title = P.meta.title; $('#hBrand').textContent = P.meta.brand || P.meta.title;
  EX = P.meta.exam; KEY = P.meta.id; RANKS = P.ranks || RANKS;
  D = {DOMS:P.DOMS, OBJ:P.OBJ, CARDS:P.CARDS, QS:P.QS, EXQ:P.EXQ || [], PBQS:P.PBQS || [], LOOK:P.LOOK || [], WK:P.WK || {}};
  D.DOMS.forEach(d => { DOMC[d.id] = `var(--d${d.n})`; DOMN[d.id] = d.t; });
  D.OBJ.forEach(o => { OB[o.id] = o; });
}
/* ---- campaigns: one app, several packs (campaigns.json lists them) ---- */
let CAMPS = null, CAMP = null;
const campKey = () => (CAMPS ? CAMPS.app : 'studyquest') + ':campaign';
function resetLookups() { EX = {}; DOMC = {}; DOMN = {}; OB = {}; CARD = {}; Q = {}; CBYO = {}; QBYO = {}; ORDER = []; NODE = {}; BADGES = []; }
async function loadCampaign(id, first) {
  stopTimers(); closeSheet();
  if (!first && P) { clearTimeout(syncT); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} if (DBREF && REMOTE_OK) { try { await pushSync(); } catch (e) {} } }
  CAMP = CAMPS ? CAMPS.list.find(c => c.id === id) || CAMPS.list[0] : null;
  const res = await fetch(CAMP ? CAMP.file : 'pack.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const np = await res.json();
  P = np; resetLookups(); applyPack();
  S = DEF();
  try { const r = localStorage.getItem(KEY); if (r) S = fix(JSON.parse(r)); } catch (e) {}
  if (!S.set.exam) S.set.exam = EX.date || '';
  index(); buildOrder(); buildBadges();
  /* a paused mock exam whose questions no longer exist (content update) can't be resumed */
  if (S.exam && S.exam.ids.some(id => !Q[id])) S.exam = null;
  if (CAMP) try { localStorage.setItem(campKey(), CAMP.id); } catch (e) {}
  if (first) { const t = location.hash.slice(1); V = {tab:TABS.includes(t) ? t : 'today', sub:null}; }
  else { V = {tab:'today', sub:null}; setHash('today'); }
  bindSync(); checkBadges(); render(); window.scrollTo(0, 0);
}
async function switchCampaign(id) {
  if (CAMP && CAMP.id === id) return;
  if (S.exam && !confirmSwitch) { sheet(`<h3 style="color:var(--acc)">Switch campaigns?</h3><p class="sub">Your mock exam in progress is saved and waits for you here.</p><div class="row sec"><button class="btn" data-act="campgo" data-id="${esc(id)}">Switch</button><button class="btn alt" data-act="close">Stay</button></div>`); return; }
  try { await loadCampaign(id); const c = CAMPS.list.find(x => x.id === id); toast('Switched to ' + (c ? c.label : id)); }
  catch (e) { console.error(e); toast('Couldn’t load that campaign. Check your connection.'); }
}
let confirmSwitch = false;
function campBar() {
  if (!CAMPS || CAMPS.list.length < 2) return '';
  return `<div class="camps" role="group" aria-label="Choose a campaign">${CAMPS.list.map(c => { const on = CAMP && c.id === CAMP.id; let done = '';
    if (!on) { try { const o = JSON.parse(localStorage.getItem(c.key) || 'null'); if (o && o.story) { const n = Object.keys(o.story).length; done = n ? n + ' done' : ''; } } catch (e) {} }
    else done = storyCount() + '/' + ORDER.length + ' done';
    return `<button class="camp ${on ? 'on' : ''}" data-act="camp" data-id="${esc(c.id)}" aria-pressed="${on}"><b>${esc(c.label)}</b><small>${esc(c.code)} · ${esc(c.sub)}</small>${done ? `<small class="cd">${esc(done)}</small>` : ''}</button>`; }).join('')}</div>`;
}
(async () => {
  try {
    try { const r = await fetch('campaigns.json'); if (r.ok) { const c = await r.json(); if (c && Array.isArray(c.list) && c.list.length) CAMPS = c; } } catch (e) {}
    let id = null;
    if (CAMPS) {
      try { id = localStorage.getItem(campKey()); } catch (e) {}
      if (!CAMPS.list.some(c => c.id === id)) {
        const has = CAMPS.list.find(c => { try { return !!localStorage.getItem(c.key); } catch (e) { return false; } });
        id = (has || CAMPS.list.find(c => c.id === CAMPS.default) || CAMPS.list[0]).id;
      }
    }
    await loadCampaign(id, true);
    connectCaps();
    /* ask the browser to keep saved progress even when the device runs low on space */
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); } catch (e) {}
  } catch (e) {
    VIEW.innerHTML = `<div class="pan" style="margin-top:12vh;text-align:center"><h1 class="ttl" style="color:var(--bad)">Couldn’t load the study data</h1><p class="sub" style="margin-inline:auto">Check your connection and reload the page.</p></div>`;
    console.error(e);
  }
})();
}
