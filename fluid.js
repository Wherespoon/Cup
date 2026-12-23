// Water physics. Units: 1 = 10 cm, seconds, 1 cubic unit = 1000 g. Gravity is real (9.8 m/s2 = 98 units/s2).
//  - the stream: parcels of water in free fall, thinning as they speed up (same flow, higher speed)
//  - the surface: a wave equation on a grid, blocked by the glass wall and by the mountain where it sticks out
//  - drops: splashes that fly, hit the wall and trickle down, or run down the mountain into the pool
//  - level: the volume that has really landed, minus the room the mountain takes
const G = 98, H = 1 / 240, K = 88, NV = 400;

// geometry of one glass: wall radius at a height, floor/mountain height at a point, grams <-> water height
export function makeCup(S) {
  const RADIUS = Math.max(...S.r), CELL = 2 * RADIUS / K, n = S.r.length - 1, D = S.depth;
  const wall = y => { const t = Math.max(0, Math.min(n - 1e-6, y / D * n)), i = t | 0; return S.r[i] + (S.r[i + 1] - S.r[i]) * (t - i); };
  const HILL = new Float32Array(K * K), dist = new Float32Array(K * K);
  const bowl = q => { for (let i = 0; i <= n; i++) if (S.r[i] >= q) { if (!i) return 0; const f = (q - S.r[i - 1]) / (S.r[i] - S.r[i - 1]); return (i - 1 + f) / n * D; } return D; };
  for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const k = j * K + i, q = dist[k] = Math.hypot(i + .5 - K / 2, j + .5 - K / 2) * CELL; HILL[k] = Math.max(bowl(Math.min(q, RADIUS * .9999)), S.hill ? S.hill[k] / 1000 : 0); }
  const VOL = new Float64Array(NV + 1), dy = D / NV;
  for (let m = 1; m <= NV; m++) { const y = (m - .5) * dy, r = wall(y); let rock = 0; if (S.hill) for (let k = 0; k < K * K; k++) if (dist[k] < r && S.hill[k] / 1000 > y) rock++; VOL[m] = VOL[m - 1] + (Math.PI * r * r - rock * CELL * CELL) * dy * 1000; }
  const full = VOL[NV]; for (let m = 0; m <= NV; m++) VOL[m] *= S.cc / full;
  const heightOf = g => { if (g <= 0) return 0; if (g >= S.cc) return D; let a = 0, b = NV; while (b - a > 1) { const m = (a + b) >> 1; if (VOL[m] <= g) a = m; else b = m; } return (a + (g - VOL[a]) / (VOL[b] - VOL[a])) / NV * D; };
  const at = (A, x, z) => { const u = Math.max(0, Math.min(K - 1.001, x / CELL + K / 2 - .5)), v = Math.max(0, Math.min(K - 1.001, z / CELL + K / 2 - .5)), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * K + i; return (A[k] * (1 - f) + A[k + 1] * f) * (1 - g) + (A[k + K] * (1 - f) + A[k + K + 1] * f) * g; };
  return { cc: S.cc, FLOOR: S.floor, DEPTH: D, RIM: S.floor + D, RADIUS, CELL, HILL, dist, wall, heightOf, at, hill: (x, z) => at(HILL, x, z), full };
}

export function makeFluid(cup, MAX = 260) {
  const { cc, FLOOR, RIM, CELL, HILL, dist, wall, heightOf, at, hill } = cup, wallAt = y => wall(y - FLOOR) - .012, ROUT = wall(cup.DEPTH) + .035;
  const h = new Float32Array(K * K), v = new Float32Array(K * K), wet = new Uint8Array(K * K);
  const drops = Array.from({ length: MAX }, () => ({ s: 0 })); let nd = 0, acc = 0, sid = 0;
  const F = { h, drops, parcels: [], landed: 0, out: 0, y: 0, busy: 0, wave: (x, z) => at(h, x, z) };
  const rnd = (a, b) => a + Math.random() * (b - a);
  // s: 1 flying, 2 on the inner wall, 3 on the mountain, 4 bubble, 5 outside of the glass, 6 resting bead
  const add = (s, x, y, z, vx, vy, vz, r, life = 9) => { const d = drops[nd = (nd + 1) % MAX]; Object.assign(d, { s, x, y, z, vx, vy, vz, r, life }); return d; };
  function mask() { F.y = heightOf(F.landed); const rw = wall(F.y); for (let k = 0; k < K * K; k++) { const w = dist[k] < rw && HILL[k] < F.y ? 1 : 0; if (!w) h[k] = v[k] = 0; wet[k] = w; } }
  function poke(x, z, amp, w) {
    const ci = x / CELL + K / 2, cj = z / CELL + K / 2, q = Math.ceil(w * 2.4 / CELL);
    for (let j = Math.max(0, cj - q | 0); j <= Math.min(K - 1, cj + q); j++) for (let i = Math.max(0, ci - q | 0); i <= Math.min(K - 1, ci + q); i++) {
      const k = j * K + i; if (!wet[k]) continue; const d = Math.hypot(i + .5 - ci, j + .5 - cj) * CELL / w; v[k] -= amp * (1 - d * d) * Math.exp(-d * d);
    }
  }
  function waves() {
    const lim = Math.min(.07, .01 + F.y * .12), depth = Math.max(.03, F.y), c2 = Math.min(.42 * CELL * CELL / H / H, G * depth * .35 + .6), k1 = c2 * H / CELL / CELL; let m = 0, n = 0;
    for (let j = 1; j < K - 1; j++) for (let i = 1; i < K - 1; i++) {
      const k = j * K + i; if (!wet[k]) continue; const c = h[k];
      const l = (wet[k - 1] ? h[k - 1] : c) + (wet[k + 1] ? h[k + 1] : c) + (wet[k - K] ? h[k - K] : c) + (wet[k + K] ? h[k + K] : c) - 4 * c;
      v[k] = (v[k] + l * k1) * .9925;
    }
    for (let k = 0; k < K * K; k++) if (wet[k]) { h[k] = Math.max(-lim, Math.min(lim, h[k] + v[k] * H)); m += h[k]; n++; }
    if (n) { m /= n; for (let k = 0; k < K * K; k++) if (wet[k]) h[k] -= m; } // water is neither made nor lost
  }
  function splash(p, rock) {
    const e = Math.min(1.5, p.q * 14), sp = Math.hypot(p.vx, p.vy);
    if (rock) {
      if (Math.random() < .5 * e + .12) { const a = rnd(0, 6.283), s = rnd(.6, 2.6); add(1, p.x, p.y + .015, p.z, Math.cos(a) * s, rnd(.8, 4.2), Math.sin(a) * s, rnd(.006, .017)); }
      const a = rnd(0, 6.283); add(3, p.x + Math.cos(a) * .015, 0, p.z + Math.sin(a) * .015, Math.cos(a) * .8, 0, Math.sin(a) * .8, rnd(.012, .026), 2.5);
    } else {
      poke(p.x, p.z, (.06 + .42 * Math.sqrt(p.q)) * sp * .1, .03 + p.r * .5);
      if (Math.random() < .3 * e) { const a = rnd(0, 6.283), s = rnd(.4, 1.9); add(1, p.x + Math.cos(a) * .05, p.y + .01, p.z + Math.sin(a) * .05, Math.cos(a) * s, rnd(1.5, 5.6), Math.sin(a) * s, rnd(.005, .015)); }
      if (F.y > .06 && Math.random() < .55 * e + .1) { const a = rnd(0, 6.283), d = rnd(0, .08), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; add(4, x, Math.max(FLOOR + hill(x, z) + .02, p.y - rnd(.04, .3)), z, rnd(-.4, .4), -rnd(0, 1.4), rnd(-.4, .4), rnd(.005, .015), rnd(.5, 1.6)); }
    }
  }
  function step() {
    for (const p of F.parcels) {
      p.vy -= G * H; p.x += p.vx * H; p.y += p.vy * H; p.z += p.vz * H; { const m = Math.hypot(p.x, p.z), rw = wallAt(p.y) - .02; if (p.y < RIM && m > rw && m < rw + .12) { p.x *= rw / m; p.z *= rw / m; p.vx *= .2; } } p.r = Math.sqrt(p.q / Math.PI / Math.max(2.4, Math.hypot(p.vx, p.vy)));
      const t = FLOOR + hill(p.x, p.z), w = FLOOR + F.y + F.wave(p.x, p.z), rock = t > FLOOR + F.y;
      if (p.y <= Math.max(t, w)) { p.dead = 1; p.y = Math.max(t, w); F.landed += p.q * H * 1000; splash(p, rock); }
    }
    if (F.parcels.some(p => p.dead)) { F.parcels = F.parcels.filter(p => !p.dead); if (F.landed > cc) { F.out += F.landed - cc; F.landed = cc; } mask(); }
    waves();
    for (const d of drops) {
      if (!d.s) continue; if ((d.life -= H) < 0) { d.s = 0; continue; }
      const top = FLOOR + F.y;
      if (d.s === 1) {
        d.vy -= G * H; d.x += d.vx * H; d.y += d.vy * H; d.z += d.vz * H; const r = Math.hypot(d.x, d.z), W = wallAt(d.y);
        if (d.y < RIM && r > W && r < W + .06) { d.x *= W / r; d.z *= W / r; d.s = 2; d.vy = 0; d.life = rnd(2, 7); continue; }
        if (r < W + .06 && d.y < RIM + .3 && r < ROUT) { const t = FLOOR + hill(d.x, d.z); if (d.y < top) { if (d.vy < 0) { poke(d.x, d.z, .5 + d.r * 40, .028); d.s = 0; } } else if (d.y < t) { d.s = 3; d.life = 2.5; d.vx *= .3; d.vz *= .3; } }
        else { const g = r < .54 ? .43 : Math.abs(d.x) < .71 && d.z < .6 && d.z > -.7 ? .362 : .004; if (d.y < g) { d.y = g; d.s = 6; d.life = g > .1 ? rnd(.3, 2.5) : rnd(4, 14); } }
      } else if (d.s === 2) { // beads cling to the glass, then trickle
        d.vy = Math.max(-1.1, d.vy - (d.r > .0095 ? 1.1 : .12) * H * (Math.random() * 1.6)); d.y += d.vy * H; { const m = Math.hypot(d.x, d.z) || 1, W = wallAt(d.y); d.x *= W / m; d.z *= W / m; } if (d.y < top) { poke(d.x * .95, d.z * .95, .25, .025); d.s = 0; }
      } else if (d.s === 3) {
        const e = .012, gx = (hill(d.x + e, d.z) - hill(d.x - e, d.z)) / (2 * e), gz = (hill(d.x, d.z + e) - hill(d.x, d.z - e)) / (2 * e), n = 1 + gx * gx + gz * gz;
        d.vx = (d.vx - G * gx / n * H) * .965; d.vz = (d.vz - G * gz / n * H) * .965; d.x += d.vx * H; d.z += d.vz * H; const r = Math.hypot(d.x, d.z); const W = wallAt(FLOOR + hill(d.x, d.z)); if (r > W + .02) { d.x *= W / r; d.z *= W / r; d.vx = d.vz = 0; }
        d.y = FLOOR + hill(d.x, d.z) + d.r * .25; if (d.y < top) { poke(d.x, d.z, .35, .028); d.s = 0; }
      } else if (d.s === 4) {
        d.vy += (2.2 - d.vy) * 6 * H; d.x += (d.vx *= .985) * H + rnd(-.0009, .0009); d.z += (d.vz *= .985) * H; d.y += d.vy * H; if (d.y > top + F.wave(d.x, d.z) - d.r) d.s = 0;
        const r = Math.hypot(d.x, d.z); const W = wallAt(d.y) - d.r; if (r > W) { d.x *= W / r; d.z *= W / r; }
      } else if (d.s === 5) { // spilling down the outside, over the plate, onto the table
        const r = Math.hypot(d.x, d.z), ux = d.x / r, uz = d.z / r;
        if (d.y > .45) { const m = wall(Math.max(0, d.y - FLOOR)) + .035; d.x = ux * m; d.z = uz * m; d.vy = Math.max(-5, d.vy - 14 * H); d.y += d.vy * H; } else if (r < .56) { d.y = .445; d.x += ux * 1.5 * H; d.z += uz * 1.5 * H; } else { d.s = 1; d.vx = ux * 1.6; d.vz = uz * 1.6; d.vy = 0; d.x = ux * .58; d.z = uz * .58; }
      }
    }
    if (F.over > 0) { F.over -= H; if (Math.random() < .8) { const a = rnd(0, 6.283), r = ROUT; add(5, Math.cos(a) * r, RIM + .005, Math.sin(a) * r, 0, -.2, 0, rnd(.012, .03), 6); } }
  }
  F.emit = (q, x, y, dir) => { F.q = q; F.src = [x, y, dir]; };       // q in g/s
  F.tick = dt => {
    if (F.fix) { const k = F.fix * Math.min(1, dt * 7); F.fix = Math.abs(F.fix) < .05 ? 0 : F.fix - k; F.landed = Math.max(0, Math.min(cc, F.landed + k)); mask(); } // follow the pouring phone
    acc = Math.min(acc + dt, .06);
    while (acc >= H) { acc -= H;
      if (F.q > .5) { const q = F.q / 1000, sp = 1.4 + q * 22; F.parcels.push({ id: sid++, x: F.src[0], y: F.src[1], z: Math.sin(sid * .09) * .003, vx: F.src[2] * sp * .42, vy: -sp * .35, vz: rnd(-.05, .05), q, r: .03 }); } else sid++;
      step(); }
  };
  F.sync = g => { let air = 0; for (const p of F.parcels) air += p.q * H * 1000; F.fix = g - F.landed - air; };
  F.set = g => { F.fix = 0; F.landed = Math.min(cc, g); F.parcels = []; h.fill(0); v.fill(0); mask(); };
  F.clear = () => { F.set(0); F.out = 0; F.over = 0; F.q = 0; drops.forEach(d => { d.s = 0; }); };
  F.clear(); return F;
}
