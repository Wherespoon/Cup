import * as L from './logic.js';
import * as net from './net.js';
const { R } = L, $ = i => document.getElementById(i), COL = ['#1c6fe8', '#f0ae0a', '#8b52d6', '#149a62'], CUP = Object.fromEntries(L.CUPS.map(c => [c.id, c]));
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k.filter(x => x != null)); return e; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const panel = $('panel'), show = (...k) => panel.replaceChildren(...k.filter(Boolean));
const btn = (cls, txt, sub, fn, id) => { const b = el('button', { className: 'b ' + cls, onclick: fn }, el('span', {}, txt)); if (sub) b.append(el('small', { textContent: sub })); if (id) b.id = id; return b; };
const store = { get(k) { try { return JSON.parse(localStorage.getItem('wb-' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('wb-' + k, JSON.stringify(v)); } catch {} } };

// ---------- sound
let ac, noise, on = store.get('snd') !== false;
function audio() { if (!on) return null; try { ac ??= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch {} return ac; }
function beep(f, d = .07, v = .05, type = 'sine') { const a = audio(); if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(v, a.currentTime); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + d); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + d); }
function hiss(go) {
  if (noise) { noise.g.gain.setTargetAtTime(0, ac.currentTime, .04); noise.s.stop(ac.currentTime + .3); noise = null; }
  const a = go && audio(); if (!a) return;
  const b = a.createBuffer(1, a.sampleRate, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (.6 + .4 * Math.sin(i / 900));
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; s.loop = true; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.2; g.gain.value = 0; g.gain.setTargetAtTime(.13, a.currentTime, .05); s.connect(f).connect(g).connect(a.destination); s.start(); noise = { s, g };
}
const label = () => { $('snd').textContent = on ? '音效 開' : '音效 關'; $('snd').setAttribute('aria-pressed', on); }; label();
$('snd').onclick = () => { on = !on; if (!on) hiss(false); store.set('snd', on); label(); beep(700); };
const rules = open => { const d = $('rules'); d.showModal ? (open ? d.showModal() : d.close()) : d.toggleAttribute('open', open); }; // plain fallback before iOS 15.4
$('how').onclick = () => rules(true); $('ok').onclick = () => rules(false);

// ---------- state
let G = null, V = null, run = 0, pick = 0, choice = store.get('cup') || 'mountain', count = store.get('count') || 3, game = store.get('game') || 'bluff', spin = 0;
let N = null, S = 0, live = [], pend = false; // N: connection, S: my seat, pend: a claim is on screen and the next turn has not started
if (!CUP[choice] && choice !== 'mystery') choice = 'mountain';
const mine = p => G.mode === 'pass' || p === S;            // played on this phone
const nm = p => G.names[p], pack = () => JSON.parse(JSON.stringify(G)), tx = m => { if (G?.mode === 'net') N?.send(m); };
const calm = () => { clearInterval(spin); $('pour').hidden = true; V?.hint(false); };
const asked = () => { const w = L.waiting(G); return G.mode === 'pass' ? w.slice(0, 1) : w; }; // on a shared phone people answer one after the other
// one tile lights up: the player whose turn it is, on the phone they hold. Elsewhere it only gets a frame.
function seats() {
  $('seats').hidden = !G; $('quit').hidden = !G; if (!G) return; const at = G.end ? G.end.won || (G.end.win && G.end.team.length ? G.end.team : [G.end.loser]) : asked();
  const pt = L.points(G), best = Math.max(...pt), race = G.n > 1 && pt.some(x => x < best); // nobody leads while all are level
  $('seats').replaceChildren(...G.names.map((_, p) => { const li = el('li', {}, el('span', { textContent: nm(p) }), G.n > 1 ? el('b', { textContent: String(pt[p]).replace('-', '−') }) : null); if (race && pt[p] === best) li.classList.add('top'); li.style.setProperty('--c', COL[p]); li.style.setProperty('--t', p === 1 ? '#10232b' : '#fff'); if (at.includes(p)) { li.classList.add(!G.end && mine(p) ? 'on' : 'at'); li.setAttribute('aria-current', 'true'); } return li; }));
}
const top = () => G.pick === 'mystery' ? R.most : G.cup; // a mystery glass does not give its size away
const said = () => { const m = G.moves[G.moves.length - 1]; return m ? el('p', { className: 'said' }, `${nm(m.p)}喊 `, el('strong', { textContent: m.c }), ' 克') : null; };

// ---------- start screen
function menu() {
  run++; N?.close(); N = null; S = 0; keep(null); $('wait').hidden = true; G = null; pend = false; hiss(false); calm(); seats(); $('net').hidden = true;
  V?.jugOut(); V?.setCup(CUP[choice] ? choice : 'mountain');
  const kinds = el('div', { className: 'many two', role: 'group', ariaLabel: '玩法' }, el('span', { textContent: '玩法' }), ...[['bluff', '吹牛'], ['honest', '誠實']].map(([id, t]) => el('button', { textContent: t, id: 'g-' + id, onclick: () => { game = id; store.set('game', id); tick(); } })));
  const many = el('div', { className: 'many', role: 'group', ariaLabel: '玩家人數' }, el('span', { textContent: '玩家人數' }), ...[1, 2, 3, 4].map(n => el('button', { textContent: n, id: 'p' + n, onclick: () => { count = n; store.set('count', n); tick(); } })));
  const tick = () => { [...many.querySelectorAll('button')].forEach((b, i) => b.setAttribute('aria-pressed', i + 1 === count)); $('m-net').disabled = count < 2; [...kinds.querySelectorAll('button')].forEach(b => b.setAttribute('aria-pressed', b.id === 'g-' + game)); };
  show(kinds, many, el('div', { className: 'r' }, btn('w', '連線玩', '一人一支手機', () => lobby(), 'm-net'), btn('d', '開始', '同一支手機', () => begin('pass', count), 'm-pass')));
  tick();
}
$('quit').onclick = menu;
function begin(mode, n, names) { clearInterval(spin); G = L.newGame(mode, n, choice, game); if (names) G.names = names; if (mode !== 'net') firstRules(); round(); }
function firstRules() { if (!store.get('seen4')) { store.set('seen4', 1); rules(true); } }

// ---------- one phone each
const canNet = !/claude/.test(location.hostname) && !window.claude && 'RTCPeerConnection' in window, PAGE = 'https://wherespoon.github.io/Cup/';
const WHY = { none: '找不到這個房間，看看房號對不對。', full: '這個房間已經滿了。', bye: '開房間的人離開了。', net: '連不上配對服務，檢查一下網路。', slow: '連不上。請每支手機都連同一個 WiFi 再試一次。' };
// remember the room, so a phone that reloads walks straight back in
let trying = null;
const me = () => L.tidy(store.get('me')), called = list => list.map((x, i) => x || L.GUEST[i]);
const keep = c => { if (c || location.hash) history.replaceState(null, '', location.pathname + (c ? '#room-' + c : '')); };
async function enterRoom(c) { trying = c; const b = $('net'); b.hidden = false; b.replaceChildren(el('h2', { textContent: `正在加入 ${c}…` }), btn('', '取消', '', menu)); try { N = await net.join(c, me(), hooks); } catch { N = null; lobby(c, WHY.net); } }
function lobby(code, note) {
  const b = $('net'); b.hidden = false; clearInterval(spin);
  const back = () => { menu(); };
  if (!canNet) return b.replaceChildren(el('h2', { textContent: '連線要用另一個網址' }), el('p', { textContent: '這個頁面不允許手機互連。請每支手機都打開：' }), el('a', { href: PAGE, textContent: PAGE }), btn('', '返回', '', menu));
  let c = '';
  const boxes = el('div', { className: 'pin', role: 'status' }), draw = () => boxes.replaceChildren(...[0, 1, 2, 3].map(i => el('b', { textContent: c[i] || '' })));
  const key = k => btn('', k, '', () => { c = k === '⌫' ? c.slice(0, -1) : (c + k).slice(0, 4); draw(); if (c.length === 4) enterRoom(c); });
  const open = btn('w', '開房間', `${game === 'honest' ? '誠實' : '吹牛'}，${count} 個人`, async () => { b.replaceChildren(el('h2', { textContent: '正在開房間…' }), btn('', '取消', '', back)); const id = ++run; try { const x = await net.host(count, me(), hooks); if (id !== run) return x.close(); N = x; S = 0; N.tell(); } catch { if (id === run) { N = null; lobby(null, WHY.net); } } }, 'open');
  draw(); b.replaceChildren(...[note && el('p', { className: 'bad', textContent: note }), open, el('p', { textContent: '或點房號加入' }), boxes, el('div', { className: 'keys' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key), btn('', '返回', '', back), key('0'), key('⌫'))].filter(Boolean));
}
let field = null; // kept while others come and go, so typing is never interrupted
function room(list) {
  const b = $('net'), n = list.filter(x => x !== null).length, names = called(list);
  const rows = list.map((x, i) => { const li = el('li', { textContent: x === null ? '等人加入…' : names[i] + (i === S ? '（你）' : '') }); li.style.setProperty('--c', COL[i]); if (x === null) li.className = 'no'; return li; });
  const go = () => Object.assign($('go'), { disabled: n < N.size, textContent: n < N.size ? `還差 ${N.size - n} 人` : '開始', onclick: () => { N.start(); b.hidden = true; live = list.map(() => true); begin('net', N.size, names); } });
  if (!b.hidden && $('who') && field?.isConnected) { $('who').replaceChildren(...rows); field.placeholder = L.GUEST[S]; if (N.host) go(); return; }
  field = el('input', { id: 'me', value: me(), placeholder: L.GUEST[S], ariaLabel: '你的名字', autocomplete: 'off', enterKeyHint: 'done' });
  let last = me(); const send = e => { if (e.isComposing) return; const v = L.tidy(field.value); if (v === last) return; last = v; store.set('me', v); N?.rename(v); };
  field.oninput = send; field.addEventListener('compositionend', () => send({})); field.onblur = () => { send({}); field.value = me(); }; field.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) field.blur(); };
  const kids = [el('p', { textContent: '房號' }), el('h2', { className: 'code', textContent: N.code })];
  if (N.host) { const q = el('div', { className: 'qr' }); qr(q, location.origin + location.pathname + '#room-' + N.code); kids.push(q, el('p', { textContent: '用相機掃，或點房號加入。' })); }
  kids.push(el('label', { className: 'me' }, el('span', { textContent: '你的名字' }), field), el('ol', { className: 'who', id: 'who' }, ...rows));
  kids.push(N.host ? btn('w', '開始', '', null, 'go') : el('p', { textContent: '等開房間的人按開始。' }), btn('', '離開', '', menu)); b.hidden = false; b.replaceChildren(...kids); if (N.host) go();
}
async function qr(box, text) { try { if (!window.qrcode) await new Promise((ok, no) => { const s = el('script', { src: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js', onload: ok, onerror: no }); document.head.append(s); }); const q = qrcode(0, 'M'); q.addData(text); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch { box.remove(); } }
function gone() { if (!G || G.mode !== 'net') return; const i = live.findIndex(x => !x); $('wait').hidden = i < 0; if (i >= 0) $('wait').textContent = i === S ? '連線中斷，正在重新連線…' : `${nm(i)}斷線了，等對方回來…`; }
const hooks = {
  people(list, on) { if (!G) return room(list); live = on; gone(); },
  joined(i, send) { if (G) send({ t: 'sync', G: pack() }); },
  seat(i) { S = i; keep(N?.code || trying); }, lost() { live[S] = false; if (G) gone(); }, back() { live[S] = true; gone(); },
  fail(why) { N = null; run++; G = null; $('wait').hidden = true; hiss(false); calm(); seats(); menu(); lobby('', WHY[why] || WHY.slow); },
  msg(m, from) {
    if (m.t === 'people') { if (!G) return room(m.names); live = m.live; return gone(); }
    if (N.host) { // only the player whose turn it is may act; pass it on to the other phone
      if (m.t === 'next') { if (G?.end) round(); return; }
      if (!G || G.end || G.pending) return; if (m.t === 'act') return act(m.a, m.v, from);
      if (from !== G.turn || G.join || G.phase && (G.phase !== 'pour' || m.t !== 'flow')) return; N.send(m, from);
    }
    if (m.G && (m.G.v !== 8 || !CUP[m.G.cupId])) return;
    if (m.t === 'round') { $('net').hidden = true; clearInterval(spin); G = m.G; table(); }
    else if (m.t === 'sync') { $('net').hidden = true; clearInterval(spin); G = m.G; run++; settle(); seats(); V?.setCup(G.cupId); V?.rockColor(G.round - 1); V?.level(G.level); G.end ? result() : next(); }
    else if (!G) return;
    else if (m.t === 'flow') { if (pend) { run++; next(); } if (V?.out) V.jugIn(COL[G.turn]); hiss(m.q > 0); V?.flow(m.q, m.h); if (m.q > 0 || m.lv) V?.sync(m.lv); }
    else if (m.t === 'claim') { G = m.G; const k = G.moves[G.moves.length - 1]; hiss(false); V?.flow(0, false); V?.sync(G.level); after(k.p, k.c); }
    else if (m.t === 'state') { G = m.G; moved(); }
    else if (m.t === 'spill') { G = m.G; spill(true); }
  },
};

// ---------- rounds
function round() { L.newRound(G); tx({ t: 'round', G: pack() }); table(); }
async function table() { const me = ++run; pend = false; calm(); $('wait').hidden = true; V?.setCup(G.cupId); V?.rockColor(G.round - 1); seats(); show(); await wait(500); if (me === run) next(); }
function next() {
  pend = false; pick = 0; if (G.join) return joinIn(); if (G.phase === 'pick') return pickCup(); if (G.phase === 'guess') return guess();
  if (mine(G.turn)) myTurn(); else watch();
}
function watch() { calm(); seats(); show(G.phase ? note(`${nm(G.turn)}倒水`) : said()); V?.jugIn(COL[G.turn]); }
const note = t => el('p', { className: 'said', textContent: t });

// ---------- decisions that are not pouring. The host (or the shared phone) applies them and tells the others.
let ask = 0;
function act(a, v, p = S) {
  if (G.mode === 'net' && !N) return; if (G.mode === 'net' && !N.host) return N.send({ t: 'act', a, v });
  if (!L.act(G, a, v, p)) return; tx({ t: 'state', G: pack() });
  if (a === 'catch' && G.mode === 'net') { clearTimeout(ask); const j = G.join; ask = setTimeout(() => { if (G?.join !== j || G.end || G.pending || !L.waiting(G).length) return; for (const q of L.waiting(G)) L.act(G, 'join', false, q); tx({ t: 'state', G: pack() }); moved(); }, 15000); }
  moved();
}
function moved() {
  if (G.phase === 'guess' && $('guess') && L.waiting(G).includes(S) && G.mode === 'net') return seats(); // someone else guessed; leave my slider alone
  run++; hiss(false); V?.flow(0, false);
  if (!G.moves.length && !G.level && G.phase !== 'pick') { clearInterval(spin); V?.setCup(G.cupId); V?.rockColor(G.round - 1); } else if (G.phase !== 'pick') V?.sync(G.level);
  L.ready(G) ? weigh() : next();
}
function joinIn() {
  calm(); seats(); V?.jugOut(); const w = asked(), p = G.mode === 'pass' ? w[0] : S, m = G.moves[G.moves.length - 1], who = Object.keys(G.join).filter(q => G.join[q]).map(nm).join('、');
  const head = el('h2', { textContent: `${who}抓${nm(m.p)}：${m.c} 克` });
  if (!w.includes(p)) return show(head, el('p', { textContent: '等其他人決定要不要一起抓' }));
  const say = v => e => { e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.disabled = true); act('join', v, p); };
  show(head, el('p', { textContent: G.mode === 'net' ? '15 秒沒按就是不跟' : `${nm(p)}要不要一起抓？` }), el('div', { className: 'r' }, btn('k', '一起抓', '', say(true), 'join'), btn('', '不跟', '', say(false), 'pass')));
}
function cupRow(list, get, set) {
  const row = el('div', { className: 'cups', role: 'group', ariaLabel: '選杯子' }), paint = () => { for (const b of row.children) b.setAttribute('aria-pressed', b.dataset.c === get()); };
  row.append(...list.map(c => { const b = el('button', { onclick: () => { set(c.id); paint(); b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); } }, el('b', { textContent: c.name }), el('small', { textContent: c.cc ? c.cc + ' cc' : '隨機，不說容量' })); b.dataset.c = c.id; return b; }));
  paint(); return row;
}
function pickCup() {
  calm(); seats(); V?.jugOut(); const p = G.turn; if (!mine(p)) return show(note(`${nm(p)}選杯子`));
  let id = G.pick; const look = x => { id = x; clearInterval(spin); if (x !== 'mystery') return V?.setCup(x); let i = 0; const f = () => V?.setCup(L.CUPS[i++ % L.CUPS.length].id); f(); spin = setInterval(f, 700); };
  const row = cupRow([...L.CUPS, { id: 'mystery', name: '神秘杯' }], () => id, look); look(id);
  show(note(`${nm(p)}選杯子`), row, btn('w', '就用這個', '', e => { e.currentTarget.disabled = true; clearInterval(spin); choice = id; store.set('cup', id); act('cup', id, p); }, 'use'));
  row.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function guess() {
  calm(); seats(); V?.jugOut(); const w = asked(), p = G.mode === 'pass' ? w[0] : S;
  if (!w.includes(p)) return show(note(`你猜 ${G.guess[p]} 克`), el('p', { textContent: '等其他人猜完' }));
  const d = dial(top(), 100, v => { d.on(false); act('guess', v, p); }); d.on(true);
  show(el('h2', { id: 'guess', textContent: `${nm(p)}猜幾克？` }), d.bar, d.row);
}

async function after(p, c) { const me = ++run; pend = true; calm(); beep(520, .1); seats(); show(said()); V?.jugOut(); await wait(1100); if (me === run) next(); }
const sender = () => { let t = 0; return (q, h, end) => { const n = performance.now(); if (!end && n - t < 55) return; t = n; tx({ t: 'flow', q: +q.toFixed(1), h, lv: +G.level.toFixed(2) }); }; };

// ---------- pouring: hold to tip the jug further, slide up to pour faster, let go to stop. Flow in grams per second.
function makeFlow() { let T = 0; return { hold: false, boost: 0, step(dt) { T = this.hold ? Math.min(1, T + dt * (.85 + this.boost * 1.7)) : Math.max(0, T - dt * 6); const t = Math.max(0, T - .08) / .92; return t * t * (85 + this.boost * 85) + (t > 0 ? 3 : 0); } }; }

async function settled() { for (let i = 0; i < 40 && V?.airborne; i++) await wait(50); }

// ---------- number dial: slider, minus, plus, tick
function dial(most, from, ok) {
  const num = el('output', { id: 'num', ariaLabel: '幾克' }), bar = el('input', { id: 'bar', type: 'range', min: 1, max: most, ariaLabel: '拉動選擇克數' });
  const minus = btn('', '−', '', null, 'less'), plus = btn('', '+', '', null, 'more'), go = btn('w', '✓', '', () => ok(pick), 'claim');
  minus.ariaLabel = '少 1 克'; plus.ariaLabel = '多 1 克'; go.ariaLabel = '就是這個數字';
  const set = v => { pick = Math.max(1, Math.min(most, Math.round(v) || 1)); num.textContent = pick; bar.value = pick; const k = (pick - 1) / (most - 1); bar.style.setProperty('--v', `calc(24px + (100% - 48px) * ${k})`); };
  for (const [b, d] of [[minus, -1], [plus, 1]]) { let t; b.onclick = () => set(pick + d); b.onpointerdown = () => { clearInterval(t); let n = 0; t = setInterval(() => { if (b.disabled || !b.isConnected) return clearInterval(t); if (++n > 4) set(pick + d * (n > 24 ? 5 : 1)); }, 70); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearInterval(t); b.oncontextmenu = e => e.preventDefault(); } // tap = 1 g, hold = keep going
  bar.oninput = () => set(+bar.value);
  let on = false; const slide = e => { const b = bar.getBoundingClientRect(); set(1 + (most - 1) * Math.max(0, Math.min(1, (e.clientX - b.left - 24) / (b.width - 48)))); }; // press anywhere on the bar, not only the knob
  bar.onpointerdown = e => { if (bar.disabled) return; e.preventDefault(); on = true; try { bar.setPointerCapture(e.pointerId); } catch {} slide(e); };
  bar.onpointermove = e => { if (on && !bar.disabled) slide(e); }; bar.onpointerup = bar.onpointercancel = bar.onlostpointercapture = () => { on = false; }; bar.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); set(from);
  return { bar, row: el('div', { className: 's' }, minus, num, plus, go), on(y) { go.disabled = minus.disabled = plus.disabled = bar.disabled = !y; num.classList.toggle('off', !y); } };
}

// ---------- your turn: press and hold the jug, then set a number. Grams are never shown.
function myTurn() {
  const me = run, p = G.turn, l = L.lastClaim(G), most = top(); seats(); V?.jugIn(COL[p]);
  const w = $('pour'), k = l && G.n > 1 ? btn('k', '抓！', `${nm(G.moves[G.moves.length - 1].p)}喊 ${l} 克`, () => { if (busy || !L.canCatch(G)) return; busy = true; k.disabled = true; act('catch', 0, p); }, 'catch') : null;
  const d = G.phase ? null : dial(most, l || 100, done), full = G.phase ? btn('w', '倒好了', '', done, 'claim') : null;
  const f = makeFlow(), out = sender(); let y0 = 0, busy = false;
  const draw = () => { if (k) k.disabled = !L.canCatch(G) || busy; const ok = G.now > .5 && !busy; d ? d.on(ok) : full.disabled = !ok; V?.hint(!busy && G.now <= .5); };
  const start = (e, y) => { e.preventDefault(); if (f.hold || G.jug[p] <= 0 || me !== run) return; y0 = y; f.hold = true; f.boost = 0; hiss(true); if (busy) return; busy = true; draw(); let last = performance.now();
    const loop = n => { if (me !== run) return; const dt = Math.max(0, Math.min(60, n - last)) / 1000; last = n; const q = f.step(dt), g = L.pour(G, q * dt), on = g > 0 || dt === 0 ? q : 0; if (q > 0 && g <= 0 && dt > 0) f.hold = false; V?.flow(on, f.hold);
      if (G.end) { f.hold = false; V?.flow(0, false); return spill(); } if (!f.hold && (q <= 0 || G.jug[p] <= 0)) { V?.flow(0, false); hiss(false); busy = false; out(0, false, true); return draw(); } out(on, f.hold); requestAnimationFrame(loop); }; requestAnimationFrame(loop); };
  const stop = () => { if (!f.hold) return; f.hold = false; hiss(false); draw(); };
  w.onpointerdown = e => { try { w.setPointerCapture(e.pointerId); } catch {} start(e, e.clientY); }; w.onpointermove = e => { if (f.hold) f.boost = Math.max(0, Math.min(1, (y0 - e.clientY) / 110)); };
  w.onpointerup = w.onpointercancel = w.onlostpointercapture = w.onblur = stop;
  w.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { if (e.repeat) e.preventDefault(); else start(e, 0); } if (e.key === 'ArrowUp' && f.hold) { e.preventDefault(); f.boost = Math.min(1, f.boost + .25); } }; w.onkeyup = e => { if (e.key === ' ' || e.key === 'Enter') stop(); }; w.oncontextmenu = e => e.preventDefault();
  function done() { if (G.now <= .5 || busy || me !== run) return; busy = true; if (G.phase) { full.disabled = true; return act('poured', +G.level.toFixed(2), p); } const c = pick; L.claim(G, c); tx({ t: 'claim', G: pack() }); G.n === 1 ? weigh() : after(p, c); }
  d ? show(k, d.bar, d.row) : show(note(`${nm(p)}倒水`), full); w.hidden = false; draw();
}

// ---------- endings
async function weigh() {
  const me = ++run; pend = false; calm(); L.weigh(G);
  const e = G.pending = G.end; G.end = null; seats(); // keep the result back until the display stops
  show(e.why === 'guess' ? note('秤重中') : G.n > 1 ? el('h2', { textContent: `${e.team.map(nm).join('、')}：「抓！」` }) : said()); beep(220, .25, .09, 'triangle'); V?.jugOut(); await wait(900); await settled(); if (me !== run) return;
  await V?.reveal(G.level, e.claim, p => beep(500 + p * 500, .03, .025), e.why === 'guess' ? '猜' : '喊'); if (me !== run) return;
  settle(); result();
}
function settle() { if (G.pending) { G.end = G.pending; G.pending = null; } }
async function spill(told) { if (!told) tx({ t: 'spill', G: pack() }); const me = ++run; pend = false; calm(); hiss(false); V?.jugOut(); seats(); show(el('h2', { textContent: '滿出來了！' })); beep(160, .4, .1, 'triangle'); await V?.spill(G.cup); if (me === run) result(); }
function result() {
  const e = G.end, d = Math.abs(Math.round(e.level) - e.claim), one = nm(e.one); calm(); seats();
  const sad = G.mode === 'net' && (e.won ? !e.won.includes(S) : e.delta[S] < 0); beep(sad ? 240 : 660, .3, .08, 'triangle');
  const text = e.why === 'spill' ? (G.n === 1 ? '倒到滿出來了' : G.n > 2 ? `${one}倒到滿出來，通賠` : `${one}倒到滿出來`)
    : G.n === 1 ? (d === 0 ? '一克不差！' : d <= R.near ? `很準，只差 ${d} 克` : `差了 ${d} 克`)
    : e.why === 'guess' ? `${e.won.map(nm).join('、')}最準！`
    : e.team.length > 1 ? (e.win ? `${one}沒吹牛，通吃！` : `${one}吹牛，通賠！`) : e.win ? `${nm(e.team[0])}抓錯了` : `${one}吹牛被抓`;
  const sign = n => n > 0 ? '+' + n : String(n).replace('-', '−'), cell = (p, big, small, on) => { const li = el('li', { className: on ? 'win' : '' }, el('span', { textContent: nm(p) }), el('b', { textContent: big }), small ? el('small', { textContent: small }) : null); li.style.setProperty('--c', COL[p]); return li; };
  const table = e.why === 'guess' ? G.n > 1 && G.names.map((_, p) => cell(p, G.guess[p], `差 ${e.off[p]}`, e.won.includes(p))) : G.n > 2 && G.names.map((_, p) => cell(p, sign(e.delta[p]), '', e.delta[p] > 0));
  show(el('h2', { textContent: text }), table ? el('ol', { className: 'sc' }, ...table) : null, btn('d', '下一局', '', () => { if (G.mode === 'net' && !N.host) N.send({ t: 'next' }); else round(); }, 'next'));
}

// ---------- boot; a new version of the page picks the game up where it was
async function boot(saved) {
  if (saved?.G?.v === 8 && saved.G.mode === 'pass') { G = saved.G; settle(); seats(); }
  const r = /^#room-(\d{4})$/.exec(location.hash);
  if (!G) menu(); else if (G.end) result(); else next();
  if (r && !G) canNet ? enterRoom(r[1]) : lobby();
  try { const { makeScene } = await import('./scene.js'); V = await makeScene($('view'), $('tag'), $('pour'), () => 104); $('load').hidden = true;
    if (G) { V.setCup(G.cupId); V.rockColor(G.round - 1); V.level(G.level); if (!G.end && !pend && !G.join && (!G.phase || G.phase === 'pour')) V.jugIn(COL[G.turn]); } else V.setCup(CUP[choice] ? choice : 'mountain'); }
  catch (e) { console.error(e); $('load').textContent = '這台裝置顯示不出 3D 畫面，看不到水位就沒辦法猜。換一台裝置或瀏覽器試試。'; }
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ G }));
if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});
