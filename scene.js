import * as THREE from 'three';
import model from './model.js';
import { SHAPES } from './cups.js';
import { makeCup, makeFluid } from './fluid.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = ms => new Promise(r => setTimeout(r, ms));
const SQ = .82;
const ease = t => t * t * (3 - 2 * t);

// A small photo studio written as a formula: glass and water bend and mirror this.
const STUDIO = `
uniform vec3 bg; uniform float night;
vec3 studio(vec3 d){
  vec3 c = mix(bg*.55, bg, smoothstep(-.7,.25,d.y));
  float az = atan(d.x,d.z);
  float soft = smoothstep(.34,.27,abs(az+1.0))*smoothstep(-.15,.0,d.y)*smoothstep(.95,.8,d.y);
  float strip = smoothstep(.10,.06,abs(az-1.25))*smoothstep(-.3,-.1,d.y)*smoothstep(.9,.7,d.y);
  float dark = smoothstep(.26,.12,abs(abs(az)-1.95))*smoothstep(.75,.3,abs(d.y));
  c = mix(c, bg*mix(.16,.5,night), dark*.85);
  return c + soft*mix(1.1,1.5,night) + strip*mix(.7,.9,night);
}`;
const VERT = `
varying vec3 vN; varying vec3 vP; varying float vH; uniform float y0; uniform float hh;
void main(){ vec4 p = vec4(position,1.); vec3 n = normal;
#ifdef USE_INSTANCING
  p = instanceMatrix*p; n = mat3(instanceMatrix)*n;
#endif
  p = modelMatrix*p; vP = p.xyz; vN = normalize(mat3(modelMatrix)*n); vH = clamp((p.y-y0)/hh,0.,1.);
  gl_Position = projectionMatrix*viewMatrix*p; }`;

export async function makeScene(canvas, tag, grip, inset) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
  gl.setPixelRatio(Math.min(devicePixelRatio, 2));
  gl.toneMapping = THREE.NeutralToneMapping;
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  gl.transmissionResolutionScale = .75;
  const S = new THREE.Scene();
  S.environment = new THREE.PMREMGenerator(gl).fromScene(new RoomEnvironment(), .04).texture;
  S.environmentIntensity = .62;
  const cam = new THREE.PerspectiveCamera(26, 1, .1, 40);
  const sun = new THREE.DirectionalLight(0xfffaf0, 2.1);
  sun.position.set(-2.6, 5, 3.2); sun.target.position.set(0, .6, 0); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 6; sun.shadow.bias = -.0005; sun.shadow.normalBias = .02;
  Object.assign(sun.shadow.camera, { left: -2.4, right: 2.4, top: 2.6, bottom: -2.2 }); S.add(sun, sun.target);

  // shared studio colours follow the page theme
  const U = { bg: { value: new THREE.Color() }, night: { value: 0 } };
  S.background = new THREE.Color();
  const theme = () => { S.background.setStyle(getComputedStyle(document.body).backgroundColor); U.night.value = S.background.r < .3 ? 1 : 0; U.bg.value.copy(S.background); if (U.night.value) U.bg.value.multiplyScalar(2.2); };
  theme(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
  const mo = new MutationObserver(theme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const shader = (frag, o = {}, u = {}) => new THREE.ShaderMaterial({ uniforms: { ...U, y0: { value: 0 }, hh: { value: 1 }, tint: { value: new THREE.Color(1, 1, 1) }, k: { value: 1 }, ...u }, vertexShader: VERT, fragmentShader: `varying vec3 vN; varying vec3 vP; varying float vH; uniform vec3 tint; uniform float k;${STUDIO}\nvoid main(){ vec3 v = normalize(vP-cameraPosition), n = normalize(vN); if(dot(n,v)>0.) n=-n; float f = pow(1.+dot(n,v),3.);${frag}\n#include <colorspace_fragment>\n}`, ...o });
  // thin glass: nearly invisible face-on, dark line and highlights at the edges
  const wallMat = () => shader(`
    float e = pow(1.+dot(n,v),2.2); vec3 r = studio(reflect(v,n)); vec3 edge = bg*mix(.22,1.5,night);
    float hi = max(0.,max(r.r,max(r.g,r.b))-max(bg.r,max(bg.g,bg.b))*1.02);
    vec3 c = mix(mix(tint,edge,.35+.65*e)*mix(vec3(1.),tint,k-1.), vec3(1.), clamp(hi,0.,1.));
    gl_FragColor = vec4(c, clamp(.035*k + e*.62 + hi*.55, 0., .92));`, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const tintMat = () => shader(`
    float e = pow(1.+dot(n,v),1.6); vec3 r = studio(reflect(v,n)); float hi = max(0.,r.g-bg.g*1.02);
    gl_FragColor = vec4(mix(tint*(1.-.45*e), vec3(1.), clamp(hi*.8,0.,1.)), clamp(mix(.24,.16,night)+e*.5+hi*.3*(1.-.5*night),0.,.9));`, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  // solid crystal: bends the studio, coloured where it is thick
  const rockMat = () => shader(`
    float d = -dot(n,v); vec3 a = refract(v,n,.66), b = refract(v,n,.62);
    vec3 t = vec3(studio(a).r, studio(mix(a,b,.5)).g, studio(b).b);
    float w = sin(a.x*17.+a.y*9.+vP.y*7.)*.5+.5, w2 = sin(b.z*21.-b.x*13.+vP.x*9.)*.5+.5;   // light folded inside the glass
    t *= mix(.62,1.12,smoothstep(.15,.7,w)); t += vec3(.55)*smoothstep(.86,.98,w2)*(.4+.6*d);
    float thick = smoothstep(.05,1.,vH);
    t *= mix(vec3(1.), tint, .12+.88*thick); t *= mix(.2,1.,smoothstep(.0,.42,d));
    vec3 q = studio(reflect(v,n)); float hi = clamp((q.g-bg.g*1.02)*1.1,0.,1.);
    gl_FragColor = vec4(mix(mix(t, q, .04+.7*f), vec3(1.), hi*.75), 1.);`, { side: THREE.DoubleSide });
  const wetMat = () => shader(`
    vec3 t = studio(refract(v,n,.75))*vec3(.62,.86,1.); t *= .55+.45*smoothstep(0.,.6,-dot(n,v)); t = mix(t, t*.5+vec3(.10,.40,.66), night);
    gl_FragColor = vec4(mix(t, studio(reflect(v,n)), .06+.8*f), k);`, { transparent: true });

  const bin = Uint8Array.from(atob(model), c => c.charCodeAt(0)).buffer;
  const g = (await new GLTFLoader().parseAsync(bin, '')).scene; S.add(g);
  g.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
  const o = n => g.getObjectByName(n), jug = o('Jug'), handle = o('JugHandle'); handle.material = handle.material.clone();
  o('ScaleBody').material.color.set(0xf4f5f1);
  // the scale is drawn a little narrower so the glass can fill more of a phone screen
  for (const m of [...g.children]) if (/^(Scale|Foot|Lcd)/.test(m.name)) { m.scale.x *= SQ; m.scale.z *= SQ; m.position.x *= SQ; m.position.z *= SQ; }
  const LOOK = { mountain: { rock: 0xffb52e }, egg: { tint: 0xf5a800 }, tall: { tint: 0x2d8f88 }, mug: { handle: 0x2438b8 } }, ROCKS = [0xffb52e, 0x7a5cf0, 0xeef4f6];
  const cups = {};
  for (const s of SHAPES) {
    const c = cups[s.id] = { geo: makeCup(s), parts: [], look: LOOK[s.id] || {} };
    for (const p of ['rock', 'in', 'tint', 'glass', 'handle']) {
      const m = o(`${s.id}_${p}`); if (!m) continue;
      m.material = p === 'rock' ? rockMat() : p === 'tint' ? tintMat() : p === 'handle' ? rockMat() : wallMat();
      m.material.uniforms.y0.value = p === 'handle' ? -9 : s.floor; m.material.uniforms.hh.value = .5;
      if (c.look[p]) m.material.uniforms.tint.value.set(c.look[p]); m.castShadow = p === 'rock'; m.receiveShadow = false; m.visible = false;
      m.renderOrder = { rock: 0, handle: 0, in: 5, tint: 5, glass: 6 }[p]; c.parts.push(m); c[p] = m;
    }
  }

  // table: shadow baked in Blender, plus a live shadow for the sun
  const tx = await new THREE.TextureLoader().loadAsync('shadow.png');
  const table = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, opacity: .8, toneMapped: false }));
  const live = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: .12, depthWrite: false }));
  table.rotation.x = live.rotation.x = -Math.PI / 2; live.position.y = .001; live.receiveShadow = true; table.scale.setScalar(SQ); table.renderOrder = -2; live.renderOrder = -1; S.add(table, live);

  // display: the .glb has no texture coordinates, so set them here (left-right, bottom-top)
  const lc = document.createElement('canvas'); lc.width = 752; lc.height = 192; const x = lc.getContext('2d');
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = 8;
  const L = o('Lcd'), lp = L.geometry.attributes.position; L.geometry.computeBoundingBox(); const bb = L.geometry.boundingBox;
  L.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: lp.count }, (_, i) => [(lp.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (lp.getY(i) - bb.min.y) / (bb.max.y - bb.min.y)]).flat(), 2));
  L.material = new THREE.MeshBasicMaterial({ map: lt, toneMapped: false }); L.receiveShadow = false;
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  const PT = { a: [8, 0, 60, 14], g: [8, 61, 60, 14], d: [8, 122, 60, 14], f: [0, 8, 14, 58], b: [62, 8, 14, 58], e: [0, 70, 14, 58], c: [62, 70, 14, 58] };
  function lcd(v) {
    x.fillStyle = '#c3d6b8'; x.fillRect(0, 0, 752, 192);
    [...String(v).padStart(3)].forEach((ch, i) => { for (const k in PT) { const [a, b, w, h] = PT[k]; x.fillStyle = SEG[ch].includes(k) ? '#14221b' : '#b8ccad'; x.beginPath(); x.roundRect(250 + i * 104 + a, 28 + b, w, h, 6); x.fill(); } });
    x.fillStyle = '#14221b'; x.font = '700 76px sans-serif'; x.fillText('g', 590, 160); lt.needsUpdate = true;
  }

  // body of water: side wall + top surface, reshaped every frame to the glass and the waves
  const SG = 72, SR = 14, TR = 18, nv = (SG + 1) * (SR + 1 + TR + 1), wg = new THREE.BufferGeometry(), wp = new Float32Array(nv * 3), wn = new Float32Array(nv * 3), ix = [];
  const quad = (b, rows, flip) => { for (let i = 0; i < rows; i++) for (let j = 0; j < SG; j++) { const a = b + i * (SG + 1) + j, c = a + SG + 1; flip ? ix.push(a, a + 1, c, a + 1, c + 1, c) : ix.push(a, c, a + 1, a + 1, c, c + 1); } };
  quad(0, SR, false); quad((SR + 1) * (SG + 1), TR, true);
  wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); wg.setAttribute('normal', new THREE.BufferAttribute(wn, 3)); wg.setIndex(ix);
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: .55, ior: 1.33, roughness: .02, attenuationColor: new THREE.Color(0x8fd0f2), attenuationDistance: .95, specularIntensity: 1, envMapIntensity: 1.4, depthWrite: false });
  const water = new THREE.Mesh(wg, waterMat); water.frustumCulled = false; water.visible = false; S.add(water);
  const cs = Array.from({ length: SG + 1 }, (_, j) => [Math.cos(j / SG * 6.28318), Math.sin(j / SG * 6.28318)]);
  // bright waterline, drawn over the glass so the level is easy to read
  const bg2 = new THREE.BufferGeometry(), bp = new Float32Array((SG + 1) * 6), bi = []; for (let j = 0; j < SG; j++) bi.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
  bg2.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bg2.setIndex(bi);
  const line = new THREE.Mesh(bg2, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, transparent: true, opacity: .9, depthWrite: false })); line.frustumCulled = false; line.renderOrder = 7; S.add(line);
  let cup, F;
  function shapeWater() {
    const C = cup.geo, Y = F.y; water.visible = line.visible = Y > .002; if (!water.visible) return; let n = 0;
    const put = (px, py, pz, nx, ny, nz) => { wp[n] = px; wp[n + 1] = py; wp[n + 2] = pz; wn[n] = nx; wn[n + 1] = ny; wn[n + 2] = nz; n += 3; };
    const edge = Math.max(.01, C.wall(Y) - .009), w = (a, b) => F.wave(a * .97, b * .97);
    for (let i = 0; i <= SR; i++) { const t = i / SR, y = Y * t, r = Math.max(.001, C.wall(y) - .009), s = (C.wall(y + .01) - C.wall(y - .01)) / .02; for (const [c, z] of cs) put(c * r, C.FLOOR + .002 + y + (i === SR ? w(c * edge, z * edge) + .009 : 0), z * r, c, -s, z); }
    const e = .02;
    for (let i = 0; i <= TR; i++) { const q = i / TR, r = edge * q, lift = .009 * Math.max(0, (q - .86) / .14) ** 2; for (const [c, z] of cs) { const a = c * r, b = z * r, sl = .9 * Math.max(0, (q - .86) / .14); put(a, C.FLOOR + .002 + Y + w(a, b) + lift, b, -(w(a + e, b) - w(a - e, b)) / (2 * e) * 1.3 - c * sl * .5, 1, -(w(a, b + e) - w(a, b - e)) / (2 * e) * 1.3 - z * sl * .5); } }
    const dark = U.night.value; line.material.color.set(dark ? 0xa8e4ff : 0x1678c2); waterMat.emissive.set(0x1d7fc0); waterMat.emissiveIntensity = dark ? .42 : 0;
    cs.forEach(([c, z], j) => { const y = C.FLOOR + .008 + Y + w(c * edge, z * edge); for (let i = 0; i < 2; i++) { bp[j * 6 + i * 3] = c * edge; bp[j * 6 + i * 3 + 1] = y + (i ? .007 : -.007); bp[j * 6 + i * 3 + 2] = z * edge; } }); bg2.attributes.position.needsUpdate = true;
    wg.attributes.position.needsUpdate = wg.attributes.normal.needsUpdate = true; wg.normalizeNormals();
  }
  // stream: a tube threaded through the falling parcels
  const TS = 10, TM = 150, tg = new THREE.BufferGeometry(), tp = new Float32Array(TS * TM * 3), tn = new Float32Array(TS * TM * 3), ti = [];
  for (let i = 0; i < TM - 1; i++) for (let j = 0; j < TS; j++) { const a = i * TS + j, b = i * TS + (j + 1) % TS; ti.push(a, b, a + TS, b, b + TS, a + TS); }
  tg.setAttribute('position', new THREE.BufferAttribute(tp, 3)); tg.setAttribute('normal', new THREE.BufferAttribute(tn, 3)); tg.setIndex(ti);
  const tube = new THREE.Mesh(tg, wetMat()); tube.material.uniforms.k.value = .74; tube.frustumCulled = false; tube.renderOrder = 4; S.add(tube);
  function shapeStream() {
    const P = F.parcels; let n = 0, prev = null, last = null;
    const ring = (p, r) => { if (n >= TM) return; for (let j = 0; j < TS; j++) { const a = j / TS * 6.2832, k = (n * TS + j) * 3, c = Math.cos(a), s = Math.sin(a); tp[k] = p.x + c * r; tp[k + 1] = p.y; tp[k + 2] = p.z + s * r; tn[k] = c; tn[k + 1] = .12; tn[k + 2] = s; } n++; };
    for (const p of P) { if (!prev || p.id - prev.id > 1) { if (prev) ring(prev, 0); ring(p, 0); } const fall = Math.max(0, lip.y - p.y); ring(p, p.r * (1 + Math.min(.32, fall * .16) * Math.sin(p.id * .55) + .06 * Math.sin(p.id * 1.7))); prev = p; }
    if (prev) { ring(prev, 0); last = prev; }
    tube.visible = n > 2; if (n) while (n < TM) ring(last, 0);
    tg.attributes.position.needsUpdate = tg.attributes.normal.needsUpdate = true;
  }
  const inst = (mat, ro) => { const m = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mat, 260); m.frustumCulled = false; m.renderOrder = ro; m.count = 0; S.add(m); return m; };
  const dm = wetMat(); dm.uniforms.k.value = .7; const dropM = inst(dm, 4), bubM = inst(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .5, depthWrite: false }), 3), M = new THREE.Matrix4();
  function shapeDrops() {
    let a = 0, b = 0;
    for (const d of F.drops) { if (!d.s) continue; let sx = d.r, sy = d.r; if (d.s === 1) sy = d.r * (1 + Math.min(.8, Math.abs(d.vy) * .12)); else if (d.s === 2) { sx *= .8; sy *= 1.5; } else if (d.s === 3) { sx *= 1.25; sy *= .55; } else if (d.s === 5) sy *= 2; else if (d.s === 6) { sx *= 1.5; sy *= .4; }
      const m = d.s === 4 ? bubM : dropM; M.makeScale(sx, sy, sx); M.setPosition(d.x, d.y, d.z); m.setMatrixAt(d.s === 4 ? b++ : a++, M); }
    dropM.count = a; bubM.count = b; dropM.instanceMatrix.needsUpdate = bubM.instanceMatrix.needsUpdate = true;
  }
  const sh = new THREE.Shape(); for (let i = 0; i <= 90; i++) { const a = i / 90 * Math.PI * 2, r = 1 + .08 * Math.sin(3 * a + 1) + .05 * Math.sin(5 * a); sh[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a)); }
  const puddle = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshPhysicalMaterial({ color: 0x5bb4ec, transparent: true, opacity: .55, roughness: .03, depthWrite: false })); puddle.rotation.x = -Math.PI / 2; puddle.position.set(0, .006, .15); puddle.visible = false; S.add(puddle);
  const mark = new THREE.Mesh(new THREE.TorusGeometry(1, .011, 10, 96).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd3331a, toneMapped: false })); mark.visible = false; mark.renderOrder = 7; S.add(mark);

  // jug hangs from its spout, so tilting keeps the lip above the glass
  const turnY = new THREE.Group(), pivot = new THREE.Group(); turnY.rotation.y = Math.PI; turnY.add(pivot); pivot.add(jug); S.add(turnY); jug.scale.setScalar(.56); jug.position.set(-.342, -.644, 0);
  const lip = new THREE.Vector3(.13, 1.7, 0); let away = 1, tilt = 0, flow = 0, held = false, was = 1, hint = false;
  const jobs = new Set();
  const tween = (ms, f) => new Promise(r => { if (calm) ms *= .4; const t0 = performance.now(); const k = t => { const p = Math.min(1, Math.max(0, (t - t0) / ms)); f(ease(p), p); if (p >= 1) { jobs.delete(k); r(); } }; jobs.add(k); });
  const v = new THREE.Vector3(); let tagY = null, view = null;
  const want = () => { const top = cup.geo.RIM + .4, low = -.27; return { c: (top + low) / 2, h: (top - low) / 2 }; };
  function aim() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, f = Math.tan(cam.fov * Math.PI / 360), a = w / h, pad = Math.min(.4, inset() / h), hh = view.h / (1 - pad), d = Math.max(hh / f, .88 / (f * a)), c = view.c + d * f * pad, cx = .13 * (1 - away);
    cam.aspect = a; cam.position.set(cx, c + d * .235, d * .972); cam.lookAt(cx, c, 0); cam.updateProjectionMatrix();
  }
  function size() { gl.setSize(canvas.clientWidth || 1, canvas.clientHeight || 1, false); if (view) aim(); }
  function setCup(id) {
    if (cup) for (const m of cup.parts) m.visible = false;
    cup = cups[id]; for (const m of cup.parts) m.visible = true; F = makeFluid(cup.geo); if (!view) view = want();
    mark.visible = false; tag.hidden = true; tagY = null; puddle.visible = false; lcd('---');
  }
  setCup('mountain'); const ro = new ResizeObserver(size); ro.observe(canvas); size();
  let t1 = performance.now();
  function frame(t) {
    const dt = Math.min(.06, Math.max(0, (t - t1) / 1000)); t1 = t;
    for (const k of [...jobs]) k(t);
    const q = want(), e = 1 - Math.exp(-dt * 6); if (Math.abs(q.h - view.h) + Math.abs(q.c - view.c) > .0005 || away !== was) { view.h += (q.h - view.h) * e; view.c += (q.c - view.c) * e; aim(); was = away; }
    const goal = away > .5 ? .1 : held || flow > 1 ? .62 + Math.min(.75, flow / 150) : .3 + (hint && !calm ? .09 * Math.max(0, Math.sin(t / 260)) * (Math.sin(t / 1600) > 0 ? 1 : 0) : 0); tilt += (goal - tilt) * (1 - Math.exp(-dt * 11));
    lip.y = cup.geo.RIM + .22; const idle = 1 - Math.min(1, Math.max(0, (tilt - .3) / .3)), lx = lip.x + idle * .14, ly = lip.y + idle * .08; turnY.position.set(lx + away * 3.4, ly + away * .25, 0); pivot.rotation.z = -tilt; turnY.visible = away < 1;
    F.emit(flow, lx - .01, ly - .012, -1); F.tick(dt); shapeWater(); shapeStream(); shapeDrops();
    if (tagY !== null) { v.set(mark.scale.x, tagY, 0).project(cam); tag.style.transform = `translate(${Math.min(canvas.clientWidth - 92, (v.x + 1) / 2 * canvas.clientWidth + 6)}px,${(1 - v.y) / 2 * canvas.clientHeight - 14}px)`; }
    if (!grip.hidden) { // invisible button: the whole top right corner, well past the jug
      const W = canvas.clientWidth, H2 = canvas.clientHeight; v.set(lip.x, .5, 0).project(cam); const x0 = Math.min((v.x + 1) / 2 * W, W * .56), y0 = 46, y1 = Math.max(y0 + 120, (1 - v.y) / 2 * H2);
      grip.style.transform = `translate(${x0}px,${y0}px)`; grip.style.width = W - x0 + 'px'; grip.style.height = Math.min(H2, y1) - y0 + 'px';
    }
    gl.render(S, cam);
  }
  gl.setAnimationLoop(frame);

  return {
    lcd, setCup,
    rockColor(n) { cups.mountain.rock.material.uniforms.tint.value.set(ROCKS[n % 3]); },
    async jugIn(color) { handle.material.color.set(color); const a = away; await tween(520, e => { away = a * (1 - e); }); },
    async jugOut() { flow = 0; held = false; const a = away; if (a < 1) await tween(420, e => { away = a + (1 - a) * e; }); },
    flow(q, h) { flow = q; held = h; },
    get airborne() { return F.parcels.length > 0; },
    level(g2) { F.set(g2); }, sync(g2) { F.sync(g2); }, hint(on) { hint = on; },
    get out() { return away > .5; },
    async reveal(g2, c, tick, word = '喊') {
      let last = -1;
      await tween(2300, (e, p) => { const n = Math.round(g2 * (1 - (1 - p) ** 3)); if (n !== last) { last = n; lcd(n); tick(p); } });
      const y = cup.geo.heightOf(c); tagY = mark.position.y = cup.geo.FLOOR + y; mark.scale.set(cup.geo.wall(y) + .06, 1, cup.geo.wall(y) + .06); mark.visible = true; tag.hidden = false; tag.textContent = `${word} ${c}`;
    },
    async spill(cc) { F.set(cc); F.over = 1.6; lcd(cc); puddle.visible = true; await tween(1700, e => { puddle.scale.setScalar(.2 + e * 1.12); }); },
  };
}
