import { tidy } from './logic.js';
// One phone each (2 to 4), one table. The phone that opens the room is the host; the others connect straight to it (WebRTC).
// A public PeerJS broker only introduces the phones to each other; after that the game data goes phone to phone.
const LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', PRE = 'battlecup-room-';
const load = src => new Promise((ok, no) => { if (window.Peer) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('load')); document.head.append(s); });
const opts = () => ({ debug: 0, ...(window.PEER_OPTS || {}) });
let lock; const awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch {} };
const token = (() => { try { return sessionStorage.wbToken ||= Math.random().toString(36).slice(2); } catch { return Math.random().toString(36).slice(2); } })();

// on: { people(names, online), start?, msg(m, seat), lost(), back(), fail(why) }
export async function host(size, name, on) {
  await load(LIB); awake();
  const seats = [{ token, name }, ...Array(size - 1).fill(null)]; let peer, dead = false, code, open = true;
  const N = { host: true, seat: 0, size, get code() { return code; }, seats, send(m, but) { seats.forEach((s, i) => { if (i && i !== but && s?.c?.open) s.c.send(m); }); }, close() { dead = true; clearInterval(beat); N.send({ t: 'bye' }); setTimeout(() => peer?.destroy(), 200); lock?.release?.(); }, start() { open = false; } };
  const tell = () => { const names = seats.map(s => s ? s.name : null), live = seats.map((s, i) => !i || !!s?.c?.open); N.send({ t: 'people', names, live }); on.people(names, live); };
  N.tell = tell; N.rename = v => { seats[0].name = v; tell(); };
  const beat = setInterval(() => { const now = Date.now(); N.send({ t: 'hb' }); seats.forEach((s, i) => { if (i && s?.c && now - s.seen > 9000) { s.c.close(); s.c = null; tell(); } }); if (peer?.disconnected && !peer.destroyed) peer.reconnect(); }, 2500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !dead) { awake(); if (peer?.disconnected && !peer.destroyed) peer.reconnect(); } });
  await new Promise((ok, no) => {
    let tries = 0; const t = setTimeout(() => no(Error('slow')), 15000);
    const go = () => { code = String(1000 + Math.random() * 9000 | 0); peer = new Peer(PRE + code, opts());
      peer.on('open', () => { clearTimeout(t); ok(); });
      peer.on('error', e => { if (e.type === 'unavailable-id' && ++tries < 6) { peer.destroy(); go(); } else if (/network|server|socket|browser/.test(e.type)) { clearTimeout(t); no(e); } });
      peer.on('connection', c => c.on('data', m => {
        let i = seats.findIndex((s, k) => k && s?.c === c);
        if (m?.t === 'join') {
          i = seats.findIndex((s, k) => k && s?.token === m.token); if (i < 0 && open) i = seats.findIndex(s => !s);
          if (i < 0) { c.send({ t: 'full' }); return setTimeout(() => c.close(), 500); }
          const old = seats[i]?.c; seats[i] = { name: tidy(m.name), token: m.token, c, seen: Date.now() }; if (old && old !== c) old.close();
          c.on('close', () => { if (seats[i]?.c === c) { seats[i].c = null; if (open) seats[i] = null; tell(); } });
          c.send({ t: 'seat', seat: i }); tell(); on.joined?.(i, x => c.send(x)); return;
        }
        if (i < 1) return; seats[i].seen = Date.now(); if (m?.t === 'name') { if (open) { seats[i].name = tidy(m.name); tell(); } return; } if (m?.t !== 'hb') on.msg(m, i);
      }));
    }; go();
  }).catch(e => { N.close(); throw e; });
  return N;
}

export async function join(code, name, on) {
  await load(LIB); awake();
  let peer, c, dead = false, seen = 0, known = false, busy = 0;
  const N = { host: false, seat: -1, code, send(m) { if (c?.open) c.send(m); }, rename(v) { name = v; N.send({ t: 'name', name }); }, close() { dead = true; clearInterval(beat); c?.close(); setTimeout(() => peer?.destroy(), 200); lock?.release?.(); } };
  const stop = why => { if (dead) return; N.close(); on.fail(why); };
  function dial() {
    if (dead || Date.now() - busy < 6000) return; busy = Date.now(); if (!peer || peer.destroyed) return fresh(); if (peer.disconnected) return fresh();
    const k = peer.connect(PRE + code, { reliable: true, serialization: 'json' });
    k.on('open', () => { c = k; seen = Date.now(); k.send({ t: 'join', name, token }); });
    k.on('data', m => { seen = Date.now(); if (m?.t === 'hb') return k.send({ t: 'hb' }); if (m?.t === 'seat') { N.seat = m.seat; if (known) on.back(); known = true; return on.seat?.(m.seat); } if (m?.t === 'full') return stop('full'); if (m?.t === 'bye') return stop('bye'); on.msg(m); });
    k.on('close', () => { if (c === k) { c = null; busy = 0; if (!dead && known) { on.lost(); setTimeout(dial, 600); } } });
  }
  function fresh() { peer?.destroy(); peer = new Peer(opts()); peer.on('open', () => { busy = 0; dial(); }); peer.on('error', e => { if (e.type === 'peer-unavailable') { if (!known) stop('none'); else busy = 0; } else if (!known && /network|server|socket|browser/.test(e.type)) stop('net'); }); }
  const beat = setInterval(() => { if (c && Date.now() - seen > 9000) { const k = c; c = null; k.close(); on.lost(); busy = 0; } if (!c) dial(); }, 2000), t0 = setTimeout(() => { if (!known) stop('slow'); }, 25000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !dead) { awake(); if (!c?.open) { busy = 0; dial(); } } });
  fresh(); return N;
}
