// Cidade 3D — polícia e bombeiros. Feito para o João.
// three.js para o 3D, cannon-es para a física. Sem pedidos à rede, sem publicidade.
import * as THREE from './lib/three.min.js';
import * as CANNON from './lib/cannon.min.js';
import { mergeGeometries } from './lib/three-addons.min.js';

// ============================================================
// Configuração
// ============================================================
const GN = 6;               // células da grelha base (a cidade é deformada a partir daqui)
const S = 54;               // distância média entre cruzamentos
const R = 12;               // largura da estrada
const HALF = (GN * S) / 2;  // 162
const LANE = 3;             // distância do centro da estrada ao centro da faixa
const SW = 3.4;             // largura do passeio
const WALK = R / 2 + 1.6;   // linha por onde andam os peões
const FRONT = R / 2 + SW + 0.4; // onde começam as fachadas
const STOP_LINE = 3.6;      // linha de paragem (depois da passadeira)
const STOP_BACK = 6.2;      // onde o centro do carro pára
const RING_IN = 5, RING_OUT = 14, RING_LANE = 9.5; // rotunda
const GROUND = 460;
const WALL = HALF + 18;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LOW = isTouch; // tablets: sombras e texturas mais leves, menos peões

// Números aleatórios com semente (a cidade é sempre igual)
let seed = 20261213;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rpick = (a) => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const hyp = Math.hypot;

// ============================================================
// Gravar estrelas e moedas
// ============================================================
const SAVE_KEY = 'cidade-3d-v1';
let save = { stars: 0, coins: 0 };
try { save = Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* */ }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* */ } };

// ============================================================
// HTML
// ============================================================
const $ = (id) => document.getElementById(id);
const ui = { menu: $('menu'), hud: $('hud'), banner: $('banner'), left: $('ctlLeft'), right: $('ctlRight'),
  foot: $('ctlFoot'), joy: $('joy'), knob: $('joyKnob'), door: $('btnDoor'),
  help: $('keysHelp'), action: $('btnAction'), action2: $('btnAction2'), mini: $('minimap') };
// ============================================================
// Som e voz
// ============================================================
let soundOn = true, actx = null;
function audio() {
  if (!soundOn) return null;
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.15, when = 0, slideTo = 0) {
  const a = audio(); if (!a) return;
  const t0 = a.currentTime + when;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
let noiseBuf = null;
function noise(dur, vol = 0.2, freq = 800) {
  const a = audio(); if (!a) return;
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  s.connect(f).connect(g).connect(a.destination); s.start(); s.stop(a.currentTime + dur);
}
const sfx = {
  star() { tone(784, 0.12, 'triangle', 0.2); tone(1046, 0.12, 'triangle', 0.2, 0.1); tone(1568, 0.3, 'triangle', 0.2, 0.2); },
  siren() { for (let i = 0; i < 6; i++) tone(i % 2 ? 640 : 900, 0.3, 'square', 0.035, i * 0.32); },
  horn() { tone(330, 0.35, 'sawtooth', 0.06); tone(415, 0.35, 'sawtooth', 0.05); },
  crash(v) { noise(0.35, Math.min(0.35, 0.05 + v * 0.02), 600); },
  bonk() { tone(200, 0.12, 'square', 0.06, 0, 90); },
  tap() { tone(520, 0.05, 'triangle', 0.08); },
};
let voice = null;
function pickVoice() { if (!('speechSynthesis' in window)) return; const vs = speechSynthesis.getVoices();
  voice = vs.find(v => /pt[-_]PT/i.test(v.lang)) || vs.find(v => /^pt/i.test(v.lang)) || null; }
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function say(text) {
  if (!soundOn || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text.replace(/\p{Extended_Pictographic}|️/gu, '').trim());
    u.lang = 'pt-PT'; if (voice) u.voice = voice; speechSynthesis.speak(u); } catch (e) { /* */ }
}
let bannerT = 0;
function banner(text, secs = 3, speak = true) {
  ui.banner.textContent = text; ui.banner.classList.remove('hidden'); bannerT = secs; if (speak) say(text);
}
function addStar() { save.stars++; persist(); updateStars(); sfx.star(); }
function updateStars() { $('menuStars').textContent = save.stars; $('hudStars').textContent = '⭐ ' + save.stars; $('hudCoins').textContent = '🪙 ' + save.coins; }
function addCoin() {
  save.coins++; persist(); updateStars();
  tone(988, 0.08, 'square', 0.06); tone(1319, 0.22, 'square', 0.06, 0.08);
  if (save.coins % 10 === 0) { addStar(); banner('10 moedas = 1 estrela! ⭐', 2.5); }
}

// ============================================================
// Three.js
// ============================================================
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LOW ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#c4d6e6');
scene.fog = new THREE.Fog(HORIZON, 160, 420);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 1200);
camera.position.set(0, 120, 160); camera.lookAt(0, 0, 0);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// Céu: gradiente, sol e nuvens procedimentais que andam com o vento.
// Também serve de "ambiente" para os reflexos (vidros e carros).
const SUN_DIR = new THREE.Vector3(0.5, 0.6, 0.3).normalize();
function makeSkyMaterial(clouds) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    defines: { OCT: LOW ? 4 : 5 },
    uniforms: { uSun: { value: SUN_DIR }, uTime: { value: 0 }, uClouds: { value: clouds ? 1 : 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uSun; uniform float uTime; uniform float uClouds; varying vec3 vDir;
      float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < OCT; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 zen = vec3(0.09, 0.27, 0.62), hor = vec3(0.66, 0.78, 0.90), gnd = vec3(0.42, 0.50, 0.50);
        vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.45)) : mix(hor, gnd, clamp(-h * 4.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 900.0) * 30.0 + pow(s, 10.0) * 0.25);
        if (uClouds > 0.5 && h > 0.0) {
          vec2 uv = d.xz / (h + 0.06) * 1.1 + vec2(uTime * 0.010, uTime * 0.004);
          float n = fbm(uv);
          float cov = smoothstep(0.42, 0.72, n);
          float n2 = fbm(uv + uSun.xz * 0.18);
          float lit = clamp(0.62 + (n - n2) * 3.0, 0.3, 1.0);
          vec3 cc = mix(vec3(0.58, 0.63, 0.72), vec3(1.0, 0.99, 0.97), lit);
          cc += vec3(1.0, 0.85, 0.65) * pow(s, 5.0) * 0.4;
          float fade = smoothstep(0.0, 0.1, h);
          c = mix(c, cc, cov * fade * 0.96);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const skyMat = makeSkyMaterial(true);
const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
sky.frustumCulled = false; sky.renderOrder = -1;
scene.add(sky);
{
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), makeSkyMaterial(false)));
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.9;
  pm.dispose();
}
// Colinas ao longe (com "neblina" pintada à mão para parecerem distantes)
{
  const segs = 96, g = new THREE.BufferGeometry(), pos = [], col = [], idx = [];
  const near = new THREE.Color('#9fb3b0'), far = new THREE.Color('#7f9d86');
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const hgt = 22 + Math.sin(a * 3 + 1) * 12 + Math.sin(a * 7 + 2) * 7 + Math.sin(a * 13) * 3;
    for (const [r, y, cc] of [[560, -2, near], [600, hgt, far]]) {
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r); col.push(cc.r, cc.g, cc.b);
    }
    if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const hills = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  hills.renderOrder = -0.5; scene.add(hills);
}

scene.add(new THREE.HemisphereLight('#dfeaff', '#5a6345', 0.6));
const sun = new THREE.DirectionalLight('#fff0d8', 3.1);
sun.position.copy(SUN_DIR).multiplyScalar(150);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3;
scene.add(sun, sun.target);
const fireLight = new THREE.PointLight('#ff7a1a', 0, 45, 1.5);
scene.add(fireLight);

// ============================================================
// Física
// ============================================================
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -20, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.friction = 0.3;
const matGround = new CANNON.Material('ground');
const matCar = new CANNON.Material('car');
const matProp = new CANNON.Material('prop');
world.addContactMaterial(new CANNON.ContactMaterial(matGround, matCar, { friction: 0.0, restitution: 0.0 }));
world.addContactMaterial(new CANNON.ContactMaterial(matCar, matCar, { friction: 0.05, restitution: 0.35 }));
world.addContactMaterial(new CANNON.ContactMaterial(matCar, matProp, { friction: 0.2, restitution: 0.3 }));
world.addContactMaterial(new CANNON.ContactMaterial(matGround, matProp, { friction: 0.5, restitution: 0.1 }));
const groundBody = new CANNON.Body({ mass: 0, material: matGround, shape: new CANNON.Plane() });
groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(groundBody);
function staticBox(x, y, z, hx, hy, hz, yaw = 0, mat = matGround) {
  const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) });
  b.position.set(x, y, z); if (yaw) b.quaternion.setFromEuler(0, yaw, 0); world.addBody(b); return b;
}
// muros invisíveis à volta da cidade
staticBox(WALL, 5, 0, 1, 5, WALL); staticBox(-WALL, 5, 0, 1, 5, WALL);
staticBox(0, 5, WALL, WALL, 5, 1); staticBox(0, 5, -WALL, WALL, 5, 1);

// ============================================================
// Grelha espacial (para perguntar "o que está perto daqui?" depressa)
// ============================================================
class Grid2 {
  constructor(cell) { this.cell = cell; this.map = new Map(); this.stamp = 0; }
  add(item, x0, z0, x1, z1) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) {
      const k = i * 4099 + j; let l = this.map.get(k); if (!l) this.map.set(k, l = []); l.push(item);
    }
  }
  query(x, z, r, out = []) {
    out.length = 0; const c = this.cell, st = ++this.stamp;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
      const l = this.map.get(i * 4099 + j); if (!l) continue;
      for (const it of l) if (it._q !== st) { it._q = st; out.push(it); }
    }
    return out;
  }
}

// ============================================================
// Texturas desenhadas em canvas
// ============================================================
function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Pequeno padrão de ruído, para dar textura ao asfalto, relva e passeios
function noisePattern(g, base, amount, size = 128, speck = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.35; i++) {
    const v = Math.random();
    x.fillStyle = v < 0.5 ? `rgba(0,0,0,${Math.random() * amount})` : `rgba(255,255,255,${Math.random() * amount * 0.8})`;
    x.fillRect(Math.random() * size, Math.random() * size, speck, speck);
  }
  return g.createPattern(c, 'repeat');
}

// ============================================================
// Rede de estradas: grelha deformada, com curvas, diagonais,
// ruas cortadas (cruzamentos em T), uma rotunda e cruzamentos de 5 vias.
// ============================================================
const nodes = [], edges = [];
function addNode(x, z, border) { const n = { id: nodes.length, x, z, edges: [], ctrl: 'stop', clear: 9, border }; nodes.push(n); return n; }
const gridN = [];
for (let i = 0; i <= GN; i++) {
  gridN[i] = [];
  for (let j = 0; j <= GN; j++) {
    const bi = i === 0 || i === GN, bj = j === 0 || j === GN;
    let x = -HALF + i * S, z = -HALF + j * S;
    if (!bi) x += (rnd() * 2 - 1) * 11;
    if (!bj) z += (rnd() * 2 - 1) * 11;
    gridN[i][j] = addNode(x, z, bi || bj);
  }
}
function link(a, b, border = false) { const e = { id: 0, a, b, bulge: 0, border, diag: false }; edges.push(e); a.edges.push(e); b.edges.push(e); return e; }
function unlink(e) {
  edges.splice(edges.indexOf(e), 1);
  e.a.edges.splice(e.a.edges.indexOf(e), 1); e.b.edges.splice(e.b.edges.indexOf(e), 1);
}
const other = (e, n) => (e.a === n ? e.b : e.a);
for (let i = 0; i <= GN; i++) for (let j = 0; j <= GN; j++) {
  if (i < GN) link(gridN[i][j], gridN[i + 1][j], j === 0 || j === GN);
  if (j < GN) link(gridN[i][j], gridN[i][j + 1], i === 0 || i === GN);
}
function connectedWithout(skip) {
  const seen = new Set([nodes[0]]), st = [nodes[0]];
  while (st.length) { const n = st.pop(); for (const e of n.edges) { if (e === skip) continue; const o = other(e, n); if (!seen.has(o)) { seen.add(o); st.push(o); } } }
  return seen.size === nodes.length;
}
// roundabout no meio da cidade
const roundNode = gridN[3][3];
// cortar algumas ruas (quarteirões maiores e cruzamentos em T)
{
  const cand = edges.filter(e => !e.border && e.a !== roundNode && e.b !== roundNode);
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  let removed = 0;
  for (const e of cand) {
    if (removed >= 9) break;
    if (e.a.edges.length <= 2 || e.b.edges.length <= 2 || !connectedWithout(e)) continue;
    unlink(e); removed++;
  }
}
// algumas ruas na diagonal (cruzamentos de 5 vias e ângulos diferentes)
{
  const used = new Set([roundNode]);
  const cells = [[1, 1], [4, 1], [1, 4], [4, 4], [2, 0], [0, 2], [5, 3], [3, 5]];
  let made = 0;
  for (const [i, j] of cells) {
    if (made >= 4) break;
    const flip = rnd() < 0.5;
    const a = flip ? gridN[i][j + 1] : gridN[i][j], b = flip ? gridN[i + 1][j] : gridN[i + 1][j + 1];
    if (used.has(a) || used.has(b)) continue;
    link(a, b).diag = true; used.add(a); used.add(b); made++;
  }
}
edges.forEach((e, i) => { e.id = i; });
// curvas: ponto de controlo desviado para o lado
for (const e of edges) {
  const mx = (e.a.x + e.b.x) / 2, mz = (e.a.z + e.b.z) / 2;
  if (e.border) { if (rnd() < 0.45) { const L = hyp(e.b.x - e.a.x, e.b.z - e.a.z), px = -(e.b.z - e.a.z) / L, pz = (e.b.x - e.a.x) / L; e.bulge = (4 + rnd() * 6) * (px * -mx + pz * -mz > 0 ? 1 : -1); } }
  else if (e.diag) e.bulge = (rnd() * 2 - 1) * 5;
  else if (rnd() < 0.6) e.bulge = (rnd() < 0.5 ? -1 : 1) * (5 + rnd() * 8);
}
function buildEdge(e) {
  const A = e.a, B = e.b, dx = B.x - A.x, dz = B.z - A.z, L = hyp(dx, dz);
  const cx = (A.x + B.x) / 2 + (-dz / L) * e.bulge, cz = (A.z + B.z) / 2 + (dx / L) * e.bulge;
  const n = Math.max(6, Math.ceil(L / 1.5)), pts = [], cum = [0];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push({ x: u * u * A.x + 2 * u * t * cx + t * t * B.x, z: u * u * A.z + 2 * u * t * cz + t * t * B.z });
    if (i) cum.push(cum[i - 1] + hyp(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }
  e.pts = pts; e.cum = cum; e.len = cum[n];
}
edges.forEach(buildEdge);
// posição e direção a uma distância t do início (a -> b)
function edgeAt(e, t) {
  const c = e.cum; t = clamp(t, 0, e.len);
  let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= t) lo = m; else hi = m; }
  const p = e.pts[lo], q = e.pts[hi], seg = c[hi] - c[lo] || 1, u = (t - c[lo]) / seg;
  const tx = (q.x - p.x) / seg, tz = (q.z - p.z) / seg;
  return { x: p.x + (q.x - p.x) * u, z: p.z + (q.z - p.z) * u, tx, tz };
}
// ponto na estrada visto de um dos nós: s = distância desde o nó "from", side = desvio para a direita de quem sai do nó
function along(e, from, s, side = 0) {
  const fwd = from === e.a, p = edgeAt(e, fwd ? s : e.len - s);
  const dx = fwd ? p.tx : -p.tx, dz = fwd ? p.tz : -p.tz;
  return { x: p.x - dz * side, z: p.z + dx * side, dx, dz };
}
// verificar que as estradas não ficam umas em cima das outras; se ficarem, endireitar
{
  const tooClose = (e1, e2) => {
    const shared = e1.a === e2.a || e1.a === e2.b ? e1.a : e1.b === e2.a || e1.b === e2.b ? e1.b : null;
    const lim = shared ? R + 3 : R + 2 * SW + 3;
    for (const p of e1.pts) {
      if (shared && hyp(p.x - shared.x, p.z - shared.z) < 22) continue;
      for (const q of e2.pts) {
        if (shared && hyp(q.x - shared.x, q.z - shared.z) < 22) continue;
        if (hyp(p.x - q.x, p.z - q.z) < lim) return true;
      }
    }
    return false;
  };
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
      const e1 = edges[i], e2 = edges[j];
      if (hyp(e1.a.x + e1.b.x - e2.a.x - e2.b.x, e1.a.z + e1.b.z - e2.a.z - e2.b.z) / 2 > 110) continue;
      if (!tooClose(e1, e2)) continue;
      const f = Math.abs(e1.bulge) > Math.abs(e2.bulge) ? e1 : e2;
      if (f.bulge !== 0) { f.bulge *= 0.4; if (Math.abs(f.bulge) < 2) f.bulge = 0; buildEdge(f); changed = true; }
    }
    if (!changed) break;
  }
}
// direção de saída de uma estrada num nó
function outDir(e, n) { const p = along(e, n, 5); return Math.atan2(p.dz, p.dx); }
for (const n of nodes) {
  n.edges.sort((a, b) => outDir(a, n) - outDir(b, n));
  const angs = n.edges.map(e => outDir(e, n));
  let minGap = Math.PI * 2;
  for (let i = 0; i < angs.length; i++) {
    const a = angs[i], b = angs[(i + 1) % angs.length];
    let g = b - a; if (g <= 0) g += Math.PI * 2; minGap = Math.min(minGap, g);
  }
  if (angs.length < 2) minGap = Math.PI;
  n.clear = clamp((R / 2 + 1.5) / Math.tan(Math.min(minGap, Math.PI * 0.95) / 2) + 1.5, R / 2 + 2.5, 20);
  if (n === roundNode) { n.ctrl = 'round'; n.clear = RING_OUT + 1.5; }
  else if (n.edges.length === 2) { n.ctrl = 'none'; n.clear = Math.min(n.clear, 8); }
  else if (n.edges.length === 4 && !n.border) n.ctrl = 'light';
  else n.ctrl = 'stop';
}
// fase do semáforo para quem chega por uma estrada (eixo "X" ou "Z")
function phaseOf(e, n) { const p = along(e, n, 8); return Math.abs(p.dx) > Math.abs(p.dz) ? 'X' : 'Z'; }
for (const n of nodes) if (n.ctrl === 'light') {
  const ph = n.edges.map(e => phaseOf(e, n));
  if (!ph.includes('X') || !ph.includes('Z')) n.ctrl = 'stop';
}
const isCrossing = (n) => n.ctrl === 'light' || n.ctrl === 'stop';

// segmentos para "que distância até à estrada?"
const segGrid = new Grid2(24);
for (const e of edges) for (let i = 0; i < e.pts.length - 1; i++) {
  const p = e.pts[i], q = e.pts[i + 1];
  segGrid.add({ ax: p.x, az: p.z, bx: q.x, bz: q.z, e }, Math.min(p.x, q.x), Math.min(p.z, q.z), Math.max(p.x, q.x), Math.max(p.z, q.z));
}
const _qs = [];
// distância ao eixo da estrada mais perto (a estrada tem R/2 de cada lado)
function roadDist(x, z, info) {
  let best = 99;
  for (const s of segGrid.query(x, z, 30, _qs)) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
    const u = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    const d = hyp(x - s.ax - vx * u, z - s.az - vz * u);
    if (d < best) { best = d; if (info) { info.e = s.e; info.tx = vx; info.tz = vz; info.px = s.ax + vx * u; info.pz = s.az + vz * u; } }
  }
  const rd = hyp(x - roundNode.x, z - roundNode.z);
  if (rd < RING_OUT + 30) best = Math.min(best, Math.max(0, rd - (RING_OUT - R / 2)));
  return best;
}
const insideCity = (x, z, m = 0) => Math.abs(x) < HALF - m && Math.abs(z) < HALF - m;
// ------------------------------------------------------------
// Fachadas: cada textura é um "módulo" de 1 janela x 1 andar
// ------------------------------------------------------------
const BAY_W = 3.6, FLOOR_H = 3.4, SHOP_H = 4.2;
function facade(draw) {
  // devolve textura de cor e de rugosidade (vidro brilhante, parede baça)
  const col = canvasTex(256, 256, (g) => draw(g, false), true);
  const rough = canvasTex(256, 256, (g) => draw(g, true), true);
  rough.colorSpace = THREE.NoColorSpace;
  return { col, rough };
}
function glassPane(g, x, y, w, h, R) {
  if (R) { g.fillStyle = '#181818'; g.fillRect(x, y, w, h); return; }
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, '#5b7489'); gr.addColorStop(0.45, '#2a3a48'); gr.addColorStop(1, '#41566a');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.beginPath(); g.moveTo(x + w * 0.15, y); g.lineTo(x + w * 0.35, y); g.lineTo(x + w * 0.1, y + h); g.lineTo(x, y + h); g.lineTo(x, y + h * 0.6); g.fill();
  // cortinas em algumas janelas
  g.fillStyle = 'rgba(240,230,210,0.25)'; g.fillRect(x, y, w * 0.2, h); g.fillRect(x + w * 0.8, y, w * 0.2, h);
}
function wallNoise(g, R, base, amt = 0.08) {
  g.fillStyle = R ? '#e0e0e0' : base; g.fillRect(0, 0, 256, 256);
  if (R) return;
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * amt})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
}
const FACADES = {
  // reboco pintado com janela de sacada e varanda de ferro (estilo Lisboa)
  plaster: facade((g, R) => {
    wallNoise(g, R, '#f2efe8');
    g.fillStyle = R ? '#b0b0b0' : '#ffffff'; g.fillRect(64, 36, 128, 188); // moldura de pedra
    glassPane(g, 76, 46, 104, 168, R);
    g.fillStyle = R ? '#999' : '#e9e6df'; g.fillRect(122, 46, 10, 168); // caixilho
    g.fillStyle = R ? '#888' : '#d6d2c8'; g.fillRect(56, 214, 144, 12); // laje da varanda
    g.strokeStyle = R ? '#777' : '#2d2f33'; g.lineWidth = 4;
    g.strokeRect(58, 176, 140, 38);
    g.lineWidth = 2; g.beginPath(); for (let x = 66; x < 198; x += 10) { g.moveTo(x, 178); g.lineTo(x, 212); } g.stroke();
    g.fillStyle = R ? '#ccc' : 'rgba(0,0,0,0.12)'; g.fillRect(0, 248, 256, 8);
  }),
  // azulejos
  azulejo: facade((g, R) => {
    g.fillStyle = R ? '#505050' : '#f4f6f8'; g.fillRect(0, 0, 256, 256);
    if (!R) {
      for (let y = 0; y < 256; y += 16) for (let x = 0; x < 256; x += 16) {
        g.fillStyle = '#2f5d9e';
        g.beginPath(); g.moveTo(x + 8, y + 2); g.lineTo(x + 14, y + 8); g.lineTo(x + 8, y + 14); g.lineTo(x + 2, y + 8); g.fill();
        g.fillStyle = '#f4f6f8'; g.beginPath(); g.arc(x + 8, y + 8, 2.5, 0, 7); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1; g.strokeRect(x, y, 16, 16);
      }
    }
    g.fillStyle = R ? '#b0b0b0' : '#e8e2d4'; g.fillRect(70, 30, 116, 196);
    glassPane(g, 80, 40, 96, 176, R);
    g.fillStyle = R ? '#999' : '#3c5a3a'; g.fillRect(80, 40, 10, 176); g.fillRect(166, 40, 10, 176); // portadas
    g.strokeStyle = R ? '#777' : '#202225'; g.lineWidth = 3; g.strokeRect(66, 180, 124, 36);
    g.lineWidth = 2; g.beginPath(); for (let x = 72; x < 190; x += 9) { g.moveTo(x, 182); g.lineTo(x, 214); } g.stroke();
  }),
  // tijolo com janelas de caixilho branco
  brick: facade((g, R) => {
    g.fillStyle = R ? '#e8e8e8' : '#9a4a32'; g.fillRect(0, 0, 256, 256);
    if (!R) {
      for (let y = 0, row = 0; y < 256; y += 12, row++) for (let x = (row % 2) * -16; x < 256; x += 32) {
        g.fillStyle = `hsl(${12 + Math.random() * 8}, ${40 + Math.random() * 15}%, ${30 + Math.random() * 10}%)`;
        g.fillRect(x + 1, y + 1, 30, 10);
      }
    }
    g.fillStyle = R ? '#aaa' : '#e9e5dc'; g.fillRect(64, 40, 128, 12); g.fillRect(60, 200, 136, 10);
    g.fillStyle = R ? '#999' : '#f5f5f5'; g.fillRect(72, 52, 112, 148);
    glassPane(g, 80, 60, 96, 132, R);
    g.fillStyle = R ? '#999' : '#f5f5f5'; g.fillRect(124, 60, 8, 132); g.fillRect(80, 122, 96, 8);
  }),
  // betão moderno com janelas em banda
  concrete: facade((g, R) => {
    wallNoise(g, R, '#d6d4cf', 0.06);
    glassPane(g, 0, 70, 256, 130, R);
    g.fillStyle = R ? '#999' : '#bfbdb8'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 70, 6, 130);
    g.fillStyle = R ? '#aaa' : '#c8c6c0'; g.fillRect(0, 200, 256, 6);
  }),
  // fachada de vidro (escritórios)
  glass: facade((g, R) => {
    g.fillStyle = R ? '#101010' : '#3e5a70'; g.fillRect(0, 0, 256, 256);
    if (!R) {
      const gr = g.createLinearGradient(0, 0, 256, 256); gr.addColorStop(0, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(0,0,0,0.15)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    }
    g.fillStyle = R ? '#2a2a2a' : '#1f2b35'; g.fillRect(0, 210, 256, 46); // faixa entre andares
    g.fillStyle = R ? '#555' : '#9aa6ae'; g.fillRect(0, 0, 6, 256); g.fillRect(125, 0, 6, 256); g.fillRect(0, 206, 256, 5);
  }),
  // rés-do-chão com montra e toldo
  shop: facade((g, R) => {
    wallNoise(g, R, '#cfc9bc', 0.06);
    g.fillStyle = R ? '#999' : '#3a3d42'; g.fillRect(14, 70, 228, 186);
    glassPane(g, 22, 80, 212, 176, R);
    if (!R) { for (let i = 0; i < 6; i++) { g.fillStyle = `hsl(${Math.random() * 360},45%,55%)`; g.fillRect(34 + i * 32, 200 + Math.random() * 20, 22, 56); } }
    // toldo às riscas
    for (let x = 0; x < 256; x += 32) { g.fillStyle = R ? '#e6e6e6' : (x / 32) % 2 ? '#f2f2f2' : '#b3342c'; g.fillRect(x, 24, 32, 44); }
    g.fillStyle = R ? '#ccc' : 'rgba(0,0,0,0.25)'; g.fillRect(0, 66, 256, 6);
    g.fillStyle = R ? '#ddd' : '#8d877b'; g.fillRect(0, 0, 256, 20);
  }),
};
const FACADE_STYLES = ['plaster', 'plaster', 'plaster', 'azulejo', 'brick', 'concrete', 'glass'];
const TINTS = {
  plaster: ['#f6e4bf', '#f3cdbb', '#eeeeea', '#f2d78a', '#cfe1ea', '#dbe9cc', '#efc7a0', '#e9b9a8', '#f5efe0'],
  azulejo: ['#ffffff', '#fff7d6', '#e3f4e4', '#dfe9ff'],
  brick: ['#ffffff', '#e9d7c9', '#f2e2d2'],
  concrete: ['#ffffff', '#f1ebdf', '#e2e8ee'],
  glass: ['#ffffff', '#d7ecff', '#e0fff0', '#fff0d8'],
  shop: ['#ffffff'],
};
const roofTex = canvasTex(128, 128, (g) => { g.fillStyle = noisePattern(g, '#77746f', 0.3, 64, 2); g.fillRect(0, 0, 128, 128); }, true);
const MATS = {};
for (const k of Object.keys(FACADES)) {
  MATS[k] = new THREE.MeshStandardMaterial({ map: FACADES[k].col, roughnessMap: FACADES[k].rough, roughness: 1,
    metalness: k === 'glass' ? 0.35 : 0.0, vertexColors: true, envMapIntensity: k === 'glass' ? 1.4 : 1 });
}
MATS.roof = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 1, vertexColors: true });
MATS.trim = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, vertexColors: true });
MATS.equip = new THREE.MeshStandardMaterial({ color: '#9ea3a8', roughness: 0.5, metalness: 0.6, vertexColors: true });
const burnMat = new THREE.MeshStandardMaterial({ color: '#1d1410', emissive: '#ff4a12', emissiveIntensity: 0.25, transparent: true, opacity: 0.55, roughness: 1, depthWrite: false });
function labelTex(text, bg, fg = '#fff') {
  return canvasTex(512, 128, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.fillStyle = fg; g.font = 'bold 76px "Trebuchet MS", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 68);
  });
}

// telhas (telhados inclinados, como em Lisboa)
const tileTex = canvasTex(128, 128, (g) => {
  g.fillStyle = '#8d3b25'; g.fillRect(0, 0, 128, 128);
  for (let y = 0, row = 0; y < 128; y += 16, row++) for (let x = (row % 2) * -8; x < 128; x += 16) {
    const gr = g.createLinearGradient(0, y, 0, y + 16);
    const l = 38 + Math.random() * 10;
    gr.addColorStop(0, `hsl(${13 + Math.random() * 6}, 58%, ${l + 8}%)`); gr.addColorStop(1, `hsl(12, 55%, ${l - 8}%)`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(x + 8, y + 8, 7.5, 9, 0, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)'; for (let y = 14; y < 128; y += 16) g.fillRect(0, y, 128, 2);
}, true);
MATS.tiles = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.75, vertexColors: true });

// ============================================================
// Prédios (retângulos rodados, virados para a estrada)
// ============================================================
// local -> mundo: x = cx + lx*c + lz*s ; z = cz - lx*s + lz*c   (a frente é +z local)
function rectOf(x, z, w, d, rot) { return { x, z, hw: w / 2, hd: d / 2, rot, c: Math.cos(rot), s: Math.sin(rot) }; }
function toLocal(r, x, z) { const dx = x - r.x, dz = z - r.z; return [dx * r.c - dz * r.s, dx * r.s + dz * r.c]; }
function toWorld(r, lx, lz) { return [r.x + lx * r.c + lz * r.s, r.z - lx * r.s + lz * r.c]; }
function rectsOverlap(A, B, m = 0) {
  for (const [ax, az] of [[A.c, -A.s], [A.s, A.c], [B.c, -B.s], [B.s, B.c]]) {
    const pr = (Q) => { const cc = Q.x * ax + Q.z * az, e = Q.hw * Math.abs(Q.c * ax - Q.s * az) + Q.hd * Math.abs(Q.s * ax + Q.c * az); return [cc - e, cc + e]; };
    const a = pr(A), b = pr(B);
    if (a[1] + m <= b[0] || b[1] + m <= a[0]) return false;
  }
  return true;
}
const buildings = [];
const bGrid = new Grid2(20);
const parks = [];
const obstacles = [];           // círculos fixos (troncos, postes, fonte, ilha da rotunda)
const oGrid = new Grid2(10);
function addObstacle(x, z, r, car = false) { const o = { x, z, r, car }; obstacles.push(o); oGrid.add(o, x - r, z - r, x + r, z + r); return o; }
const platforms = [];           // coisas onde se pode subir a pé (bancos, peças de Lego)
const pGrid = new Grid2(10);
function addPlatform(r, top) { r.top = top; platforms.push(r); const e = r.hw + r.hd; pGrid.add(r, r.x - e, r.z - e, r.x + e, r.z + e); return r; }
const _qb = [];
function footprintOK(r, minRoad = FRONT - 0.2, gap = 0) {
  for (const B of bGrid.query(r.x, r.z, r.hw + r.hd + 4, _qb)) if (rectsOverlap(r, B, gap)) return false;
  for (let lx = -r.hw; lx <= r.hw + 0.01; lx += Math.max(1, r.hw / 4)) for (const lz of [-r.hd, r.hd]) if (!pointOK(...toWorld(r, lx, lz), minRoad)) return false;
  for (let lz = -r.hd; lz <= r.hd + 0.01; lz += Math.max(1, r.hd / 4)) for (const lx of [-r.hw, r.hw]) if (!pointOK(...toWorld(r, lx, lz), minRoad)) return false;
  return pointOK(r.x, r.z, minRoad);
}
function pointOK(x, z, minRoad) {
  if (!insideCity(x, z, 2)) return false;
  if (roadDist(x, z) < minRoad) return false;
  for (const p of parks) if (hyp(x - p.x, z - p.z) < p.r + 1) return false;
  return true;
}

// Peças de geometria guardadas por material; no fim junta-se tudo (poucos draw calls)
const pieces = {};
function piece(key, geo, tint) {
  const c = new THREE.Color(tint || '#ffffff');
  const n = geo.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (geo.index) geo = geo.toNonIndexed();
  (pieces[key] = pieces[key] || []).push(geo);
}
const matOf = (r) => new THREE.Matrix4().makeRotationY(r.rot).setPosition(r.x, 0, r.z);
// 4 paredes com UVs em metros (módulos de janela inteiros)
function walls(key, M, y0, w, h, d, tint, floorH) {
  const nu = (len) => Math.max(1, Math.round(len / BAY_W)), nv = Math.max(1, Math.round(h / floorH));
  const faces = [[0, d / 2, 0, w], [Math.PI, -d / 2, 0, w], [Math.PI / 2, 0, w / 2, d], [-Math.PI / 2, 0, -w / 2, d]];
  for (const [rot, oz, ox, len] of faces) {
    const p = new THREE.PlaneGeometry(len, h);
    const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nu(len), uv.getY(i) * nv);
    p.rotateY(rot); p.translate(ox, y0 + h / 2, oz); p.applyMatrix4(M);
    piece(key, p, tint);
  }
}
function boxPiece(key, M, x, y, z, w, h, d, tint) { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); b.applyMatrix4(M); piece(key, b, tint); }
function gableRoof(M, w, d, h, rh, wallTint) {
  const ov = 0.45, hw = w / 2 + ov, hd = d / 2 + ov, T = 2.2;
  const ye = h - ov * rh / (d / 2), yr = h + rh, sl = hyp(hd, yr - ye) / T;
  const P = [
    [-hw, ye, hd, 0, 0], [hw, ye, hd, w / T, 0], [hw, yr, 0, w / T, sl],
    [-hw, ye, hd, 0, 0], [hw, yr, 0, w / T, sl], [-hw, yr, 0, 0, sl],
    [hw, ye, -hd, 0, 0], [-hw, ye, -hd, w / T, 0], [-hw, yr, 0, w / T, sl],
    [hw, ye, -hd, 0, 0], [-hw, yr, 0, w / T, sl], [hw, yr, 0, 0, sl],
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap(p => [p[0], p[1], p[2]]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(P.flatMap(p => [p[3], p[4]]), 2));
  g.computeVertexNormals(); g.applyMatrix4(M); piece('tiles', g, '#ffffff');
  const t = new THREE.BufferGeometry();
  t.setAttribute('position', new THREE.Float32BufferAttribute([w / 2, h, d / 2, w / 2, h, -d / 2, w / 2, yr, 0, -w / 2, h, -d / 2, -w / 2, h, d / 2, -w / 2, yr, 0], 3));
  t.computeVertexNormals(); t.applyMatrix4(M); piece('trim', t, wallTint);
}
function addBuilding(r, h, style, opts = {}) {
  const w = r.hw * 2, d = r.hd * 2, M = matOf(r);
  const tints = TINTS[style]; const tint = tints[(opts.tintIdx ?? Math.floor(rnd() * 99)) % tints.length];
  const shops = style !== 'glass' && h > 9 && !opts.station;
  if (shops) {
    walls('shop', M, 0, w, SHOP_H, d, '#ffffff', SHOP_H);
    walls(style, M, SHOP_H, w, h - SHOP_H, d, tint, FLOOR_H);
    boxPiece('trim', M, 0, SHOP_H, 0, w + 0.3, 0.35, d + 0.3, '#e6e1d6'); // cornija
  } else walls(style, M, 0, w, h, d, tint, style === 'glass' ? 4 : FLOOR_H);
  const pitched = opts.pitched;
  if (pitched) {
    gableRoof(M, w, d, h, Math.min(3.6, d * 0.3), new THREE.Color(tint).multiplyScalar(0.92).getStyle());
    if (rnd() < 0.5) boxPiece('trim', M, w * 0.25, h + 2, -d * 0.1, 0.7, 2.6, 0.7, '#d8d2c6'); // chaminé
  } else {
    const roof = new THREE.PlaneGeometry(w, d); roof.rotateX(-Math.PI / 2); roof.translate(0, h, 0);
    const ruv = roof.attributes.uv; for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * w / 4, ruv.getY(i) * d / 4);
    roof.applyMatrix4(M); piece('roof', roof, '#ffffff');
    const pt = style === 'glass' ? '#8a97a1' : '#e4e0d8';
    boxPiece('trim', M, 0, h + 0.45, d / 2 - 0.15, w, 0.9, 0.3, pt); boxPiece('trim', M, 0, h + 0.45, -d / 2 + 0.15, w, 0.9, 0.3, pt);
    boxPiece('trim', M, w / 2 - 0.15, h + 0.45, 0, 0.3, 0.9, d - 0.6, pt); boxPiece('trim', M, -w / 2 + 0.15, h + 0.45, 0, 0.3, 0.9, d - 0.6, pt);
    const units = 1 + Math.floor(rnd() * 3);
    for (let u = 0; u < units; u++) {
      const uw = 1.2 + rnd() * 2, ud = 1.2 + rnd() * 2, uh = 0.8 + rnd() * 1.4;
      boxPiece('equip', M, (rnd() - 0.5) * (w - uw - 1.5), h + uh / 2, (rnd() - 0.5) * (d - ud - 1.5), uw, uh, ud, '#ffffff');
    }
    if (h > 20 && rnd() < 0.5) { // depósito de água
      const c = new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12); c.translate(w * 0.2, h + 2.6, -d * 0.2); c.applyMatrix4(M); piece('equip', c, '#d0c4b0');
    }
  }
  staticBox(r.x, h / 2, r.z, r.hw, h / 2, r.hd, r.rot);
  const b = Object.assign(r, { h, style, station: opts.station || null });
  buildings.push(b);
  const e = r.hw + r.hd; bGrid.add(b, r.x - e, r.z - e, r.x + e, r.z + e);
  return b;
}
function finishCity() {
  for (const [key, list] of Object.entries(pieces)) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), MATS[key]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

// ============================================================
// Construir a cidade
// ============================================================
const treeSpots = [], lampSpots = [], binSpots = [], benchSpots = [], coinSpots = [];
const pickStyle = () => FACADE_STYLES[Math.floor(rnd() * FACADE_STYLES.length)];
const centerF = (x, z) => clamp(1 - hyp(x, z) / 200, 0, 1);

// --- Quartel da polícia e dos bombeiros ---
function placeStation(kind, tx, tz, avoid) {
  const cands = edges.filter(e => !e.border && !e.diag && e.bulge === 0 && e.len > 44 && e !== avoid && e.a !== roundNode && e.b !== roundNode)
    .sort((p, q) => hyp((p.a.x + p.b.x) / 2 - tx, (p.a.z + p.b.z) / 2 - tz) - hyp((q.a.x + q.b.x) / 2 - tx, (q.a.z + q.b.z) / 2 - tz));
  for (const e of cands) for (const side of [1, -1]) {
    const p = along(e, e.a, e.len / 2), nx = -p.dz * side, nz = p.dx * side;
    const r = rectOf(p.x + nx * (FRONT + 9.5), p.z + nz * (FRONT + 9.5), 30, 18, Math.atan2(-nx, -nz));
    if (!footprintOK(r)) continue;
    const isPolice = kind === 'police';
    const b = addBuilding(r, 11, isPolice ? 'concrete' : 'brick', { station: kind, tintIdx: isPolice ? 2 : 0 });
    b.edge = e; b.side = side;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshStandardMaterial({ map: labelTex(isPolice ? 'POLÍCIA' : 'BOMBEIROS', isPolice ? '#0d47a1' : '#b71c1c'), roughness: 0.5 }));
    { const [x, z] = toWorld(r, 0, r.hd + 0.08); sign.position.set(x, 8.4, z); } sign.rotation.y = r.rot; scene.add(sign);
    const doorTex = canvasTex(256, 256, (g) => { g.fillStyle = isPolice ? '#d8dde3' : '#c62828'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 3); });
    for (const dx of [-8, 0, 8]) {
      const door = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.6, metalness: 0.3 }));
      const [x, z] = toWorld(r, dx, r.hd + 0.06); door.position.set(x, 2.5, z); door.rotation.y = r.rot; scene.add(door);
    }
    return b;
  }
  throw new Error('sem lugar para o quartel');
}
const policeHQ = placeStation('police', -60, -10);
const fireHQ = placeStation('fire', 60, 40, policeHQ.edge);

// --- Parques ---
for (let k = 0; k < 600 && parks.length < 3; k++) {
  const x = (rnd() * 2 - 1) * (HALF - 30), z = (rnd() * 2 - 1) * (HALF - 30), rd = roadDist(x, z);
  if (rd < 21) continue;
  if (parks.some(p => hyp(p.x - x, p.z - z) < 70)) continue;
  if (buildings.some(b => hyp(b.x - x, b.z - z) < 30)) continue;
  parks.push({ x, z, r: Math.min(rd - FRONT + 0.6, 26) });
}

// --- Prédios ao longo das ruas ---
function streetBuilding(r, tower) {
  const f = centerF(r.x, r.z);
  if (tower) return addBuilding(r, 22 + Math.floor(rnd() * (4 + f * 9)) * 4, rnd() < 0.6 ? 'glass' : 'concrete');
  const style = pickStyle(), h = SHOP_H + (1 + Math.floor(rnd() * (2 + f * 4.5))) * FLOOR_H;
  const pitched = (style === 'plaster' || style === 'azulejo' || style === 'brick') && h < 20 && rnd() < 0.6;
  return addBuilding(r, h, style, { pitched });
}
for (const e of edges) for (const side of [1, -1]) {
  let s = e.a.clear + 0.5 + rnd() * 2;
  while (s < e.len - e.b.clear - 4) {
    const tower = rnd() < 0.1 && e.bulge === 0;
    let w = tower ? 18 + rnd() * 6 : 8 + rnd() * 5, d = tower ? 18 + rnd() * 6 : 10 + rnd() * 5;
    if (e.bulge !== 0) w = Math.min(w, 9.5);
    const mk = () => { const p = along(e, e.a, s + w / 2), nx = -p.dz * side, nz = p.dx * side;
      return rectOf(p.x + nx * (FRONT + d / 2), p.z + nz * (FRONT + d / 2), w, d, Math.atan2(-nx, -nz)); };
    let r = mk();
    if (!footprintOK(r)) { w = 8; d = 9; r = mk(); if (!footprintOK(r)) { s += 2.5; continue; } }
    streetBuilding(r, tower && w > 10);
    s += w + (rnd() < 0.6 ? 0.06 : 0.6 + rnd() * 2.5);
  }
}
// --- Prédios no interior dos quarteirões grandes ---
for (let k = 0; k < 900; k++) {
  const x = (rnd() * 2 - 1) * (HALF - 14), z = (rnd() * 2 - 1) * (HALF - 14), info = {};
  const rd = roadDist(x, z, info);
  if (rd < FRONT + 7 || rd > 90) continue;
  const rot = Math.atan2(info.px - x, info.pz - z);
  const tower = rnd() < 0.3;
  const w = tower ? 16 + rnd() * 6 : 10 + rnd() * 7, d = tower ? 16 + rnd() * 6 : 10 + rnd() * 6;
  const r = rectOf(x, z, w, d, rot);
  if (!footprintOK(r, FRONT + 1, 1.5)) continue;
  streetBuilding(r, tower);
}
// --- Ilha da rotunda: relva e uma estátua ---
addObstacle(roundNode.x, roundNode.z, RING_IN + 0.3, true);
{
  const stone = new THREE.MeshStandardMaterial({ color: '#cfc8b8', roughness: 0.8 });
  const bronze = new THREE.MeshStandardMaterial({ color: '#6d5a3a', roughness: 0.45, metalness: 0.8 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.2, 2.2, 8), stone); base.position.set(roundNode.x, 1.1, roundNode.z);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 7, 12), stone); col.position.set(roundNode.x, 5.7, roundNode.z);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), bronze); top.position.set(roundNode.x, 9.9, roundNode.z);
  for (const m of [base, col, top]) { m.castShadow = true; scene.add(m); }
}
// --- Conteúdo dos parques ---
const legoBricks = [];
parks.forEach((p, pi) => {
  for (let t = 0; t < p.r * 1.1; t++) {
    const a = rnd() * Math.PI * 2, rr = 7 + rnd() * (p.r - 9);
    const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
    if (Math.abs(x - p.x) < 2.6 || Math.abs(z - p.z) < 2.6 || Math.abs(hyp(x - p.x, z - p.z) - 9) < 2) continue;
    treeSpots.push([x, z]);
  }
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; benchSpots.push([p.x + Math.cos(a) * 10.6, p.z + Math.sin(a) * 10.6, Math.atan2(-Math.cos(a), -Math.sin(a))]); }
  for (let k = 0; k < 5; k++) { const a = rnd() * Math.PI * 2, rr = 4 + rnd() * (p.r - 6); coinSpots.push([p.x + Math.cos(a) * rr, 0.9, p.z + Math.sin(a) * rr]); }
  if (pi === 0) {
    // escada de peças de Lego gigantes para saltar
    const cols = ['#e53935', '#fdd835', '#1e88e5', '#43a047'];
    [[-4.5, -3, 0.9], [-1.5, -3, 1.8], [1.5, -3, 2.7], [4.5, -3, 3.6]].forEach(([dx, dz, top], i) => {
      const r = addPlatform(rectOf(p.x + dx, p.z + dz, 2.8, 2.8, 0), top);
      legoBricks.push({ x: r.x, z: r.z, top, color: cols[i] });
      coinSpots.push([r.x, top + 0.9, r.z]);
    });
  } else if (pi === 1) {
    // chafariz
    addObstacle(p.x, p.z, 3.3, true);
    const stone = new THREE.MeshStandardMaterial({ color: '#d8d0c0', roughness: 0.8 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 0.8, 24), stone); basin.position.set(p.x, 0.4, p.z);
    const water = new THREE.Mesh(new THREE.CircleGeometry(3.0, 24), new THREE.MeshStandardMaterial({ color: '#4f9fd0', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 }));
    water.rotation.x = -Math.PI / 2; water.position.set(p.x, 0.72, p.z);
    const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.4, 12), stone); mid.position.set(p.x, 1.2, p.z);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 0.4, 0.5, 16), stone); bowl.position.set(p.x, 2.4, p.z);
    for (const m of [basin, water, mid, bowl]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
    p.fountain = { x: p.x, z: p.z };
  }
});
benchSpots.forEach(([x, z, a]) => addPlatform(rectOf(x, z, 2.0, 0.7, a), 0.55));

// --- Árvores, candeeiros e caixotes ao longo das ruas ---
for (const e of edges) for (const side of [1, -1]) {
  const s0 = e.a.clear + 5, s1 = e.len - e.b.clear - 5;
  for (let s = s0 + rnd() * 6; s < s1; s += 12 + rnd() * 5) {
    if (rnd() > 0.55) continue;
    const p = along(e, e.a, s, side * (R / 2 + SW - 0.9));
    if (roadDist(p.x, p.z) < R / 2 + SW - 1.2) continue;
    if (bGrid.query(p.x, p.z, 25, _qb).some(B => { const [lx, lz] = toLocal(B, p.x, p.z); return Math.abs(lx) < B.hw + 1.2 && Math.abs(lz) < B.hd + 1.2; })) continue;
    treeSpots.push([p.x, p.z, 0.75]);
  }
  for (let s = s0 + (side > 0 ? 0 : 13); s < s1; s += 26) {
    const p = along(e, e.a, s, side * (R / 2 + 0.6));
    if (roadDist(p.x, p.z) < R / 2 + 0.4) continue;
    const nx = -p.dz * side, nz = p.dx * side;
    lampSpots.push([p.x, p.z, Math.atan2(-nx, -nz)]);
  }
  if (s1 - s0 > 10) {
    const p = along(e, e.a, s0 + rnd() * (s1 - s0), side * (R / 2 + SW - 0.7));
    if (roadDist(p.x, p.z) > R / 2 + SW - 1) binSpots.push([p.x, p.z]);
  }
  if (rnd() < 0.35 && s1 - s0 > 10) { const p = along(e, e.a, s0 + rnd() * (s1 - s0), side * WALK); coinSpots.push([p.x, 0.9, p.z]); }
}
// árvores nos espaços livres e à volta da cidade
for (let k = 0, n = 0; k < 900 && n < 110; k++) {
  const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
  if (roadDist(x, z) < FRONT + 1.5 || parks.some(p => hyp(p.x - x, p.z - z) < p.r + 2)) continue;
  if (bGrid.query(x, z, 25, _qb).some(B => { const [lx, lz] = toLocal(B, x, z); return Math.abs(lx) < B.hw + 2.5 && Math.abs(lz) < B.hd + 2.5; })) continue;
  treeSpots.push([x, z]); n++;
}
for (let a = 0; a < 220; a++) {
  const x = (rnd() * 2 - 1) * (HALF + 70), z = (rnd() * 2 - 1) * (HALF + 70);
  if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 16) continue;
  treeSpots.push([x, z]);
}
finishCity();

// ============================================================
// Chão: estradas, passeios, passadeiras, linhas — tudo numa só textura
// ============================================================
const GT = LOW ? 2048 : 4096;
const groundTex = canvasTex(GT, GT, (g) => {
  const m = GT / GROUND, X = (v) => (v + GROUND / 2) * m;
  const path = (e, off, s0 = 0, s1 = e.len) => {
    g.beginPath(); let first = true;
    for (let s = s0; ; s = Math.min(s1, s + 1.5)) { const p = along(e, e.a, s, off); first ? g.moveTo(X(p.x), X(p.z)) : g.lineTo(X(p.x), X(p.z)); first = false; if (s >= s1) break; }
  };
  const disc = (x, z, r) => { g.beginPath(); g.arc(X(x), X(z), r * m, 0, Math.PI * 2); g.fill(); };
  // relva
  g.fillStyle = noisePattern(g, '#5b8a3c', 0.2, 128, 2); g.fillRect(0, 0, GT, GT);
  // calçada à volta dos prédios
  const plaza = noisePattern(g, '#b9b3a6', 0.14, 128, 1);
  g.fillStyle = plaza;
  for (const b of buildings) {
    g.save(); g.translate(X(b.x), X(b.z)); g.rotate(-b.rot); g.fillRect(-(b.hw + 1.6) * m, -(b.hd + 1.6) * m, (b.hw + 1.6) * 2 * m, (b.hd + 1.6) * 2 * m); g.restore();
  }
  // parques
  const grassL = noisePattern(g, '#67a046', 0.22, 128, 2), sand = noisePattern(g, '#d8c79c', 0.15, 64, 1);
  for (const p of parks) {
    g.fillStyle = grassL; disc(p.x, p.z, p.r);
    g.strokeStyle = sand; g.lineWidth = 3.2 * m;
    g.beginPath(); g.arc(X(p.x), X(p.z), 9 * m, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(X(p.x - p.r), X(p.z)); g.lineTo(X(p.x + p.r), X(p.z)); g.moveTo(X(p.x), X(p.z - p.r)); g.lineTo(X(p.x), X(p.z + p.r)); g.stroke();
    g.fillStyle = sand; disc(p.x, p.z, 6.5);
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  // passeios (calçada portuguesa)
  const side = noisePattern(g, '#cfcabe', 0.16, 128, 1);
  g.strokeStyle = side; g.fillStyle = side; g.lineWidth = (R + 2 * SW) * m;
  for (const e of edges) { path(e, 0); g.stroke(); }
  disc(roundNode.x, roundNode.z, RING_OUT + SW);
  // lancil e sarjeta
  g.strokeStyle = '#e2ded5'; g.fillStyle = '#e2ded5'; g.lineWidth = (R + 0.7) * m;
  for (const e of edges) { path(e, 0); g.stroke(); }
  disc(roundNode.x, roundNode.z, RING_OUT + 0.35);
  g.strokeStyle = 'rgba(40,40,40,0.9)'; g.fillStyle = 'rgba(40,40,40,0.9)'; g.lineWidth = (R + 0.25) * m;
  for (const e of edges) { path(e, 0); g.stroke(); }
  disc(roundNode.x, roundNode.z, RING_OUT + 0.12);
  // asfalto
  const asphalt = noisePattern(g, '#3a3d42', 0.22, 128, 1);
  g.strokeStyle = asphalt; g.fillStyle = asphalt; g.lineWidth = R * m;
  for (const e of edges) { path(e, 0); g.stroke(); }
  disc(roundNode.x, roundNode.z, RING_OUT);
  // marcas de pneus e remendos
  g.strokeStyle = 'rgba(0,0,0,0.09)'; g.lineWidth = 0.7 * m;
  for (const e of edges) for (const o of [-LANE - 0.8, -LANE + 0.8, LANE - 0.8, LANE + 0.8]) { path(e, o, e.a.clear, e.len - e.b.clear); g.stroke(); }
  for (const e of edges) for (let i = 0; i < e.len / 25; i++) {
    const p = along(e, e.a, rnd() * e.len, (rnd() * 2 - 1) * 4);
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
    g.save(); g.translate(X(p.x), X(p.z)); g.rotate(Math.atan2(p.dz, p.dx)); g.fillRect(0, 0, (1 + rnd() * 3) * m, (1 + rnd() * 2) * m); g.restore();
  }
  // ilha da rotunda
  g.fillStyle = '#e2ded5'; disc(roundNode.x, roundNode.z, RING_IN + 0.4);
  g.fillStyle = grassL; disc(roundNode.x, roundNode.z, RING_IN);
  // linhas
  g.lineCap = 'butt';
  const white = 'rgba(240,240,235,0.92)';
  for (const e of edges) {
    const ea = isCrossing(e.a) ? e.a.clear + STOP_LINE + 1 : e.a.clear + 1, eb = isCrossing(e.b) ? e.b.clear + STOP_LINE + 1 : e.b.clear + 1;
    g.strokeStyle = white; g.lineWidth = 0.16 * m; g.setLineDash([2.5 * m, 2.5 * m]);
    path(e, 0, ea, e.len - eb); g.stroke(); g.setLineDash([]);
    g.lineWidth = 0.12 * m;
    for (const o of [-R / 2 + 0.45, R / 2 - 0.45]) { path(e, o, e.a.clear, e.len - e.b.clear); g.stroke(); }
    // passadeira, linha de paragem e "STOP" escrito no chão
    for (const n of [e.a, e.b]) {
      if (n.ctrl === 'round') {
        // dentes de tubarão (dar prioridade)
        g.fillStyle = white;
        for (let q = 0.3; q < R / 2 - 0.3; q += 0.9) {
          const p = along(e, n, n.clear + 0.6, -q);
          g.save(); g.translate(X(p.x), X(p.z)); g.rotate(Math.atan2(p.dz, p.dx));
          g.beginPath(); g.moveTo(-0.6 * m, -0.35 * m); g.lineTo(-0.6 * m, 0.35 * m); g.lineTo(0.3 * m, 0); g.fill(); g.restore();
        }
        continue;
      }
      if (!isCrossing(n)) continue;
      const p0 = along(e, n, n.clear + 1.5);
      g.save(); g.translate(X(p0.x), X(p0.z)); g.rotate(Math.atan2(p0.dz, p0.dx)); g.fillStyle = white;
      for (let q = -R / 2 + 0.6; q < R / 2 - 0.5; q += 1.2) g.fillRect(-1.5 * m, q * m, 3 * m, 0.6 * m);
      g.restore(); g.fillStyle = white;
      // quem chega ao nó n vem na faixa da esquerda de quem sai (side < 0)
      const ps = along(e, n, n.clear + STOP_LINE);
      g.save(); g.translate(X(ps.x), X(ps.z)); g.rotate(Math.atan2(ps.dz, ps.dx));
      g.fillRect(-0.25 * m, -R / 2 * m, 0.5 * m, R / 2 * m);
      if (n.ctrl === 'stop') {
        g.rotate(-Math.PI / 2); g.font = `bold ${2.4 * m}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.scale(1, 1.6); g.fillText('STOP', LANE * m, (3.4 * m) / 1.6);
      }
      g.restore();
    }
  }
  // tampas de esgoto
  g.fillStyle = '#2b2d30';
  for (const e of edges) { const p = along(e, e.a, e.len * rnd(), (rnd() < 0.5 ? -1 : 1) * LANE); disc(p.x, p.z, 0.35); }
});
const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND),
  new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92, metalness: 0 }));
groundMesh.rotation.x = -Math.PI / 2; groundMesh.receiveShadow = true;
scene.add(groundMesh);
const farGrass = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: '#557f3a', roughness: 1 }));
farGrass.rotation.x = -Math.PI / 2; farGrass.position.y = -0.05; scene.add(farGrass);

// ============================================================
// Árvores, candeeiros, bancos, sinais — com InstancedMesh (rápido no tablet)
// ============================================================
const tmpColor = new THREE.Color();
const dummy = new THREE.Object3D();
function instanced(geo, mat, spots, fn, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, spots.length);
  spots.forEach((s, i) => { dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); fn(dummy, s, i); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
  m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
}
// árvores: copa feita de várias "bolas" com cores diferentes
{
  const parts = [];
  for (const [ox, oy, oz, r] of [[0, 0, 0, 1.9], [1.1, -0.4, 0.4, 1.4], [-1.0, -0.3, -0.5, 1.5], [0.2, 0.9, -0.3, 1.3], [-0.3, -0.2, 1.1, 1.3]]) {
    const g = new THREE.IcosahedronGeometry(r, LOW ? 0 : 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(p.getX(i) * 7.1 + p.getY(i) * 3.3 + p.getZ(i) * 5.3) * 0.13); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    g.translate(ox, oy, oz);
    const n = p.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = 0.7 + Math.random() * 0.4 + p.getY(i) * 0.05; col[i * 3] = 0.85 * v; col[i * 3 + 1] = v; col[i * 3 + 2] = 0.7 * v; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const crownGeo = mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p; }));
  crownGeo.computeVertexNormals();
  const crown = instanced(crownGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.9, flatShading: true }), treeSpots,
    (o, [x, z, s0], i) => { const s = (s0 || 1) * (0.85 + ((i * 37) % 10) / 22); o.position.set(x, 4.6 * s, z); o.scale.set(s, s * 0.95, s); o.rotation.set(0, i * 2.1, 0); });
  const greens = ['#3f7a2e', '#4d8a35', '#5b9440', '#386b2a', '#6a9c45'];
  treeSpots.forEach((_, i) => crown.setColorAt(i, tmpColor.set(greens[i % greens.length])));
  instanced(new THREE.CylinderGeometry(0.18, 0.3, 3.4, 7), new THREE.MeshStandardMaterial({ color: '#5b4331', roughness: 1 }), treeSpots,
    (o, [x, z, s0]) => { const s = s0 || 1; o.position.set(x, 1.7 * s, z); o.scale.set(s, s, s); });
}
treeSpots.forEach(([x, z]) => { if (Math.abs(x) < HALF + 10 && Math.abs(z) < HALF + 10) { staticBox(x, 1.5, z, 0.3, 1.5, 0.3); addObstacle(x, z, 0.4); } });
// candeeiros: poste, braço e luminária
{
  const metal = new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.5, metalness: 0.7 });
  instanced(new THREE.CylinderGeometry(0.08, 0.13, 7, 8), metal, lampSpots, (o, [x, z]) => { o.position.set(x, 3.5, z); });
  const arm = new THREE.BoxGeometry(0.08, 0.08, 2); arm.translate(0, 6.9, 1);
  instanced(arm, metal, lampSpots, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
  const head = new THREE.BoxGeometry(0.35, 0.14, 0.8); head.translate(0, 6.82, 2);
  instanced(head, metal, lampSpots, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
  const bulb = new THREE.BoxGeometry(0.28, 0.03, 0.65); bulb.translate(0, 6.74, 2);
  instanced(bulb, new THREE.MeshBasicMaterial({ color: '#fff6dc' }), lampSpots, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; }, false);
}
lampSpots.forEach(([x, z]) => { staticBox(x, 3, z, 0.15, 3, 0.15); addObstacle(x, z, 0.25); });
// bancos de jardim (dá para subir para cima deles)
{
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a32', roughness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.5, metalness: 0.6 });
  const seat = new THREE.BoxGeometry(2.0, 0.08, 0.6); seat.translate(0, 0.5, 0);
  const back = new THREE.BoxGeometry(2.0, 0.45, 0.07); back.translate(0, 0.85, -0.3);
  instanced(mergeGeometries([seat, back]), wood, benchSpots, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
  const legs = [];
  for (const sx of [-0.85, 0.85]) { const l = new THREE.BoxGeometry(0.08, 0.5, 0.55); l.translate(sx, 0.25, 0); legs.push(l); }
  instanced(mergeGeometries(legs), iron, benchSpots, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
}
// peças de Lego gigantes no parque infantil
if (legoBricks.length) {
  const brick = new THREE.BoxGeometry(2.8, 1, 2.8); brick.translate(0, -0.5, 0);
  const studs = [];
  for (const sx of [-0.7, 0.7]) for (const sz of [-0.7, 0.7]) { const c = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 16); c.translate(sx, 0.15, sz); studs.push(c); }
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0 });
  const bm = instanced(brick, mat, legoBricks, (o, b) => { o.position.set(b.x, b.top, b.z); o.scale.set(1, b.top, 1); });
  const sm = instanced(mergeGeometries(studs), mat, legoBricks, (o, b) => { o.position.set(b.x, b.top, b.z); });
  legoBricks.forEach((b, i) => { bm.setColorAt(i, tmpColor.set(b.color)); sm.setColorAt(i, tmpColor.set(b.color)); });
  legoBricks.forEach(b => staticBox(b.x, b.top / 2, b.z, 1.4, b.top / 2, 1.4));
}

// ---------- Semáforos e STOP ----------
// Para cada estrada que chega a um cruzamento: um poste à direita de quem chega, antes da passadeira.
const lightHeads = { X: [], Z: [] }, stopSigns = [], poleSpots = [];
for (const n of nodes) {
  if (!isCrossing(n)) continue;
  for (const e of n.edges) {
    // quem chega anda no sentido -d; a sua direita é o lado negativo de "along"
    const p = along(e, n, n.clear + STOP_LINE - 0.3, -(R / 2 + 0.9));
    const face = Math.atan2(p.dx, p.dz); // virado para quem chega
    if (n.ctrl === 'light') { lightHeads[phaseOf(e, n)].push([p.x, p.z, face]); poleSpots.push([p.x, p.z]); }
    else stopSigns.push([p.x, p.z, face]);
  }
}
const poleMat = new THREE.MeshStandardMaterial({ color: '#4a5257', roughness: 0.45, metalness: 0.6 });
instanced(new THREE.CylinderGeometry(0.1, 0.12, 5.4, 8), poleMat, poleSpots, (o, [x, z]) => { o.position.set(x, 2.7, z); });
poleSpots.forEach(([x, z]) => { staticBox(x, 2.3, z, 0.15, 2.3, 0.15); addObstacle(x, z, 0.25); });
const allHeads = [...lightHeads.X, ...lightHeads.Z];
{
  const housing = new THREE.BoxGeometry(0.5, 1.6, 0.42); housing.translate(0, 4.9, 0.08);
  const plate = new THREE.BoxGeometry(0.85, 1.95, 0.04); plate.translate(0, 4.9, -0.12);
  const visors = [];
  for (let i = 0; i < 3; i++) { const v = new THREE.CylinderGeometry(0.2, 0.2, 0.22, 12, 1, true, -Math.PI / 2, Math.PI); v.rotateX(Math.PI / 2); v.translate(0, 5.4 - i * 0.5 + 0.02, 0.38); visors.push(v.toNonIndexed()); }
  instanced(mergeGeometries([housing.toNonIndexed(), plate.toNonIndexed(), ...visors]), new THREE.MeshStandardMaterial({ color: '#1d1f21', roughness: 0.6, side: THREE.DoubleSide }), allHeads,
    (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
}
const LIGHT_ON = { r: new THREE.Color('#ff1744'), y: new THREE.Color('#ffc400'), g: new THREE.Color('#00e676') };
const LIGHT_OFF = { r: new THREE.Color('#3a0c0c'), y: new THREE.Color('#3a3000'), g: new THREE.Color('#0b2e18') };
const lampMats = { X: {}, Z: {} };
const lampGeo = new THREE.CircleGeometry(0.17, 16); lampGeo.translate(0, 0, 0.3);
for (const axis of ['X', 'Z']) {
  ['r', 'y', 'g'].forEach((c, ci) => {
    const mat = new THREE.MeshBasicMaterial({ color: LIGHT_OFF[c] });
    lampMats[axis][c] = mat;
    instanced(lampGeo, mat, lightHeads[axis], (o, [x, z, a]) => { o.position.set(x, 5.4 - ci * 0.5, z); o.rotation.y = a; }, false);
  });
}
const LIGHT_CYCLE = 18;
function lightState(axis, t) {
  const p = t % LIGHT_CYCLE;
  if (axis === 'X') return p < 7 ? 'g' : p < 9 ? 'y' : 'r';
  return p < 9 ? 'r' : p < 16 ? 'g' : 'y';
}
function updateLights(t) {
  for (const axis of ['X', 'Z']) {
    const s = lightState(axis, t);
    for (const c of ['r', 'y', 'g']) lampMats[axis][c].color.copy(c === s ? LIGHT_ON[c] : LIGHT_OFF[c]);
  }
}
// Sinal de STOP a sério: octógono direito (lado plano em cima), placa de metal com rebordo branco, poste cinzento
{
  const STOP_R = 0.42;
  const stopTex = canvasTex(256, 256, (g) => {
    g.translate(128, 128);
    const oct = (r) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); };
    g.fillStyle = '#ffffff'; oct(128); g.fill();
    g.fillStyle = '#c8102e'; oct(116); g.fill();
    g.fillStyle = '#ffffff'; g.font = 'bold 74px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STOP', 0, 4);
  });
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; const f = i ? 'lineTo' : 'moveTo'; shape[f](Math.cos(a) * STOP_R, Math.sin(a) * STOP_R); }
  shape.closePath();
  const front = new THREE.ShapeGeometry(shape);
  const uv = front.attributes.uv, pos = front.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (2 * STOP_R) + 0.5, pos.getY(i) / (2 * STOP_R) + 0.5);
  front.translate(0, 2.35, 0.09);
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false }); plate.translate(0, 2.35, 0.06);
  instanced(front, new THREE.MeshStandardMaterial({ map: stopTex, roughness: 0.5 }), stopSigns, (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
  const metal = new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.4, metalness: 0.7 });
  const post = new THREE.CylinderGeometry(0.045, 0.045, 2.75, 8); post.translate(0, 1.37, 0);
  const clamp1 = new THREE.BoxGeometry(0.12, 0.08, 0.08); clamp1.translate(0, 2.15, 0.03);
  const clamp2 = clamp1.clone(); clamp2.translate(0, 0.4, 0);
  instanced(mergeGeometries([plate, post.toNonIndexed(), clamp1.toNonIndexed(), clamp2.toNonIndexed()].map(g => { g.deleteAttribute('uv'); return g; })), metal, stopSigns,
    (o, [x, z, a]) => { o.position.set(x, 0, z); o.rotation.y = a; });
  stopSigns.forEach(([x, z]) => { staticBox(x, 1.3, z, 0.1, 1.3, 0.1); addObstacle(x, z, 0.2); });
}
// ============================================================
// Veículos
// ============================================================
// Todos os veículos olham para +z (frente). Malhas feitas de peças juntas por material.
const VM = {
  glass: new THREE.MeshStandardMaterial({ color: '#141c24', roughness: 0.05, metalness: 0.3, envMapIntensity: 1.6 }),
  tire: new THREE.MeshStandardMaterial({ color: '#161616', roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: '#c9cdd1', roughness: 0.25, metalness: 0.9 }),
  trim: new THREE.MeshStandardMaterial({ color: '#1e2023', roughness: 0.6 }),
  chrome: new THREE.MeshStandardMaterial({ color: '#dfe3e6', roughness: 0.2, metalness: 1 }),
  head: new THREE.MeshStandardMaterial({ color: '#fffbea', emissive: '#fff1c2', emissiveIntensity: 0.7, roughness: 0.2 }),
  tail: new THREE.MeshStandardMaterial({ color: '#8e1010', emissive: '#ff1a1a', emissiveIntensity: 0.5, roughness: 0.3 }),
  blue: new THREE.MeshStandardMaterial({ color: '#0d3b8c', roughness: 0.35, metalness: 0.3 }),
  white: new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.35, metalness: 0.3 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#e9d33a', roughness: 0.4, metalness: 0.2 }),
};
const paintCache = {};
const paint = (c) => paintCache[c] || (paintCache[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.28, metalness: 0.55, envMapIntensity: 1.2 }));
// perfil lateral (u = comprimento, v = altura) extrudido na largura
function extrudeSide(pts, width, bevel = 0.06) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]); else s.lineTo(p[0], p[1]);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
const bx = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
function wheelGeos(list, W, z, r = 0.36, wid = 0.26) {
  for (const sx of [-1, 1]) {
    const t = new THREE.CylinderGeometry(r, r, wid, 18); t.rotateZ(Math.PI / 2); t.translate(sx * (W / 2 - wid / 2 + 0.02), r, z); list.tire.push(t);
    const h = new THREE.CylinderGeometry(r * 0.6, r * 0.6, wid + 0.02, 12); h.rotateZ(Math.PI / 2); h.translate(sx * (W / 2 - wid / 2 + 0.03), r, z); list.rim.push(h);
  }
}
const geoCache = {};
function vehicleGeos(kind) {
  if (geoCache[kind]) return geoCache[kind];
  const L = { paint: [], glass: [], tire: [], rim: [], trim: [], head: [], tail: [], chrome: [], blue: [], white: [], yellow: [] };
  if (kind === 'fire') {
    const W = 2.5, Lt = 8.2, hl = Lt / 2;
    // cabine com frente ligeiramente inclinada
    L.paint.push(extrudeSide([[hl - 2.6, 0.55], [hl, 0.55], [hl, 2.1], [hl - 0.25, 3.05], [hl - 2.6, 3.05]], W, 0.08));
    L.glass.push(extrudeSide([[hl - 0.02, 1.95], [hl - 0.27, 2.9], [hl - 1.7, 2.9], [hl - 1.7, 1.95]], W + 0.02, 0));
    // carroçaria com cacifos
    L.paint.push(bx(W, 2.15, Lt - 2.7, 0, 1.62, -1.3));
    L.chrome.push(bx(W + 0.04, 0.08, Lt - 2.8, 0, 1.55, -1.3));
    for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) L.trim.push(bx(0.02, 1.4, 1.1, sx * (W / 2 + 0.01), 1.7, -3.9 + i * 1.3));
    L.white.push(bx(W + 0.03, 0.16, Lt - 0.2, 0, 0.9, 0));
    L.yellow.push(bx(W + 0.035, 0.08, Lt - 0.3, 0, 1.05, 0));
    // escada no tejadilho
    for (const sx of [-0.45, 0.45]) L.chrome.push(bx(0.08, 0.12, Lt - 2.4, sx, 2.95, -1.0));
    for (let i = 0; i < 14; i++) L.chrome.push(bx(0.9, 0.05, 0.06, 0, 2.97, -4.6 + i * 0.5));
    L.trim.push(bx(0.6, 0.5, 0.6, 0, 2.9, -4.4));
    L.chrome.push(bx(0.22, 0.22, 1.3, 0, 3.25, hl - 2.4)); // canhão de água
    L.trim.push(bx(W, 0.35, 0.2, 0, 0.6, hl + 0.05));
    L.chrome.push(bx(W * 0.7, 0.5, 0.04, 0, 1.3, hl + 0.01)); // grelha
    for (const sx of [-1, 1]) { L.head.push(bx(0.35, 0.22, 0.05, sx * 0.85, 1.25, hl + 0.02)); L.tail.push(bx(0.3, 0.2, 0.05, sx * 1.0, 1.0, -hl + 0.05)); }
    wheelGeos(L, W, hl - 1.3, 0.52, 0.36); wheelGeos(L, W, -1.9, 0.52, 0.36); wheelGeos(L, W, -3.1, 0.52, 0.36);
  } else {
    const W = kind === 'police' ? 1.9 : 1.85, Lc = kind === 'police' ? 4.6 : 4.3, hl = Lc / 2;
    L.paint.push(extrudeSide([[-hl, 0.32], [hl - 0.2, 0.32], [hl, 0.36, hl, 0.62], [hl - 0.08, 0.84], [hl - 0.5, 0.97, hl - 1.15, 0.99], [-hl + 0.6, 1.0], [-hl + 0.05, 0.98, -hl, 0.78]], W, 0.08));
    const rf = Lc * 0.08, rr = -Lc * 0.24;
    L.glass.push(extrudeSide([[hl - 1.2, 0.97], [rf, 1.44], [rr, 1.44], [-hl + 0.7, 0.99]], W - 0.3, 0.04));
    L.paint.push(bx(W - 0.34, 0.06, rf - rr - 0.1, 0, 1.47, (rf + rr) / 2)); // tejadilho
    L.paint.push(bx(0.08, 0.5, 0.08, W / 2 - 0.2, 1.2, rf - 0.15)); L.paint.push(bx(0.08, 0.5, 0.08, -W / 2 + 0.2, 1.2, rf - 0.15)); // pilares B
    L.trim.push(bx(W + 0.02, 0.18, 0.14, 0, 0.42, hl + 0.02)); L.trim.push(bx(W + 0.02, 0.18, 0.14, 0, 0.42, -hl - 0.02));
    L.trim.push(bx(W * 0.45, 0.14, 0.03, 0, 0.62, hl + 0.01));
    for (const sx of [-1, 1]) {
      L.head.push(bx(0.42, 0.13, 0.06, sx * 0.6, 0.7, hl - 0.03));
      L.tail.push(bx(0.42, 0.13, 0.06, sx * 0.6, 0.78, -hl + 0.02));
      L.trim.push(bx(0.1, 0.08, 0.2, sx * (W / 2 + 0.05), 1.0, hl - 1.25)); // espelhos
    }
    wheelGeos(L, W, hl - 0.85); wheelGeos(L, W, -hl + 0.9);
    if (kind === 'police') {
      for (const sx of [-1, 1]) { L.blue.push(bx(0.02, 0.22, Lc * 0.86, sx * (W / 2 + 0.04), 0.62, 0)); L.yellow.push(bx(0.02, 0.05, Lc * 0.86, sx * (W / 2 + 0.045), 0.49, 0)); }
      L.trim.push(bx(1.2, 0.08, 0.32, 0, 1.53, -0.1));
    }
  }
  const out = {};
  for (const [k, list] of Object.entries(L)) if (list.length) {
    const lst = list.map(g => { const n = g.index ? g.toNonIndexed() : g; if (n.attributes.uv) n.deleteAttribute('uv'); return n; });
    out[k] = mergeGeometries(lst);
  }
  return (geoCache[kind] = out);
}
const CAR_DIMS = { car: [1.9, 1.5, 4.3], police: [1.95, 1.6, 4.6], fire: [2.5, 3.0, 8.2], robber: [1.9, 1.5, 4.3] };
const policeDecal = labelTex('POLÍCIA', 'rgba(0,0,0,0)', '#0d3b8c');
function makeVehicleMesh(kind, color) {
  const g = new THREE.Group();
  const geos = vehicleGeos(kind === 'robber' ? 'car' : kind);
  const bodyColor = kind === 'police' ? '#f4f4f2' : kind === 'fire' ? '#b71c1c' : kind === 'robber' ? '#1b1d21' : color;
  for (const [k, geo] of Object.entries(geos)) {
    const m = new THREE.Mesh(geo, k === 'paint' ? paint(bodyColor) : VM[k]);
    m.castShadow = true; g.add(m);
  }
  const [w, , l] = CAR_DIMS[kind];
  if (kind === 'police') {
    for (const sx of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), new THREE.MeshBasicMaterial({ map: policeDecal, transparent: true }));
      d.position.set(sx * (w / 2 + 0.06), 0.86, -0.1); d.rotation.y = sx * Math.PI / 2; g.add(d);
    }
    g.userData.lights = [new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.26), new THREE.MeshBasicMaterial({ color: '#2979ff' })),
      new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.26), new THREE.MeshBasicMaterial({ color: '#ff1744' }))];
    g.userData.lights[0].position.set(-0.3, 1.65, -0.1); g.userData.lights[1].position.set(0.3, 1.65, -0.1);
    g.userData.lights.forEach(m => g.add(m));
  }
  if (kind === 'fire') {
    g.userData.lights = [new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: '#2979ff' })),
      new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.3), new THREE.MeshBasicMaterial({ color: '#ff1744' }))];
    g.userData.lights[0].position.set(-0.6, 3.15, l / 2 - 0.4); g.userData.lights[1].position.set(0.6, 3.15, l / 2 - 0.4);
    g.userData.lights.forEach(m => g.add(m));
  }
  if (kind === 'robber') {
    const bag = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), new THREE.MeshStandardMaterial({ color: '#b8923c', roughness: 0.9 }));
    bag.scale.set(1, 0.8, 1); bag.position.set(0, 1.75, -0.6); g.add(bag);
  }
  scene.add(g);
  return g;
}
const vehicles = []; // todos os carros com física
function makeVehicle(kind, x, z, yaw, color) {
  const [w, h, l] = CAR_DIMS[kind];
  const mass = kind === 'fire' ? 6000 : 1200;
  const body = new CANNON.Body({ mass, material: matCar, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, l / 2)),
    linearDamping: 0.05, angularDamping: 0.6, allowSleep: false });
  body.shapeOffsets[0].set(0, 0, 0);
  body.position.set(x, h / 2 + 0.05, z);
  body.quaternion.setFromEuler(0, yaw, 0);
  body.angularFactor.set(0, 1, 0);
  world.addBody(body);
  const mesh = makeVehicleMesh(kind, color);
  const v = { kind, body, mesh, h, l, w, stunned: 0, wp: [], speed: 0, wait: 0 };
  body.userData = v;
  vehicles.push(v);
  return v;
}
function removeVehicle(v) {
  world.removeBody(v.body); scene.remove(v.mesh);
  const i = vehicles.indexOf(v); if (i >= 0) vehicles.splice(i, 1);
}
const _f = new CANNON.Vec3(), _z = new CANNON.Vec3(0, 0, 1);
function forwardOf(body) { body.quaternion.vmult(_z, _f); _f.y = 0; const n = Math.hypot(_f.x, _f.z) || 1; return { x: _f.x / n, z: _f.z / n }; }
function yawOf(body) { const f = forwardOf(body); return Math.atan2(f.x, f.z); }
function syncMesh(v) {
  v.mesh.position.set(v.body.position.x, v.body.position.y - v.h / 2, v.body.position.z);
  v.mesh.quaternion.copy(v.body.quaternion);
}
// Mantém o carro direito (só roda em Y) e controla velocidade sem derrapar
function driveBody(v, targetSpeed, steer, accel, dt, grip = 10) {
  const b = v.body, f = forwardOf(b);
  const vel = b.velocity;
  let fs = vel.x * f.x + vel.z * f.z;
  let lx = vel.x - f.x * fs, lz = vel.z - f.z * fs;
  const k = Math.max(0, 1 - grip * dt); lx *= k; lz *= k;
  if (fs < targetSpeed) fs = Math.min(targetSpeed, fs + accel * dt); else fs = Math.max(targetSpeed, fs - accel * 1.6 * dt);
  vel.x = f.x * fs + lx; vel.z = f.z * fs + lz;
  b.angularVelocity.y = steer;
  b.angularVelocity.x = 0; b.angularVelocity.z = 0;
  v.speed = fs;
}

// ============================================================
// Colisões contra prédios: além da física, empurramos sempre os carros para fora
// das paredes (assim nunca atravessam um prédio, mesmo a grande velocidade).
// ============================================================
const _push = { x: 0, z: 0 };
const _qb2 = [], _qo = [];
function circlePush(x, z, r, forCar) {
  let bx = 0, bz = 0, bd = 0;
  for (const B of bGrid.query(x, z, r + 1, _qb2)) {
    const [lx, lz] = toLocal(B, x, z);
    const cx = clamp(lx, -B.hw, B.hw), cz = clamp(lz, -B.hd, B.hd);
    let px, pz, d;
    if (cx === lx && cz === lz) { // o centro está lá dentro: sair pela parede mais perto
      const ex = B.hw - Math.abs(lx), ez = B.hd - Math.abs(lz);
      if (ex < ez) { d = ex + r; px = (lx < 0 ? -1 : 1) * d; pz = 0; } else { d = ez + r; px = 0; pz = (lz < 0 ? -1 : 1) * d; }
    } else {
      const dx = lx - cx, dz = lz - cz, dist = hyp(dx, dz);
      if (dist >= r) continue;
      d = r - dist; px = (dx / dist) * d; pz = (dz / dist) * d;
    }
    if (d > bd) { bd = d; bx = px * B.c + pz * B.s; bz = -px * B.s + pz * B.c; }
  }
  for (const o of oGrid.query(x, z, r + 1, _qo)) {
    if (forCar && !o.car) continue;
    const dx = x - o.x, dz = z - o.z, dist = hyp(dx, dz), m = r + o.r;
    if (dist >= m || dist < 1e-6) continue;
    if (m - dist > bd) { bd = m - dist; bx = (dx / dist) * bd; bz = (dz / dist) * bd; }
  }
  _push.x = bx; _push.z = bz; return bd;
}
function collideStatic(v) {
  const b = v.body, f = forwardOf(b), r = v.w / 2 + 0.05, n = v.kind === 'fire' ? 4 : 3;
  let hit = 0;
  for (let pass = 0; pass < 3; pass++) {
    let best = 0, px = 0, pz = 0;
    for (let k = 0; k < n; k++) {
      const off = (k / (n - 1) - 0.5) * (v.l - 2 * r);
      const d = circlePush(b.position.x + f.x * off, b.position.z + f.z * off, r, true);
      if (d > best) { best = d; px = _push.x; pz = _push.z; }
    }
    if (best <= 0.001) break;
    b.position.x += px; b.position.z += pz;
    const nx = px / best, nz = pz / best, vn = b.velocity.x * nx + b.velocity.z * nz;
    if (vn < 0) { b.velocity.x -= nx * vn * 1.25; b.velocity.z -= nz * vn * 1.25; hit = Math.max(hit, -vn); }
  }
  // nunca sair da cidade
  b.position.x = clamp(b.position.x, -WALL + 2, WALL - 2); b.position.z = clamp(b.position.z, -WALL + 2, WALL - 2);
  return hit;
}

// ============================================================
// Trânsito (carros controlados pelo computador) a seguir as estradas
// ============================================================
const stopDist = (n) => (n.ctrl === 'none' ? n.clear : n.ctrl === 'round' ? n.clear + 1 : n.clear + STOP_BACK);
// pontos da faixa da direita, de um nó até à linha de paragem do outro
function lanePath(e, from) {
  const to = other(e, from), s0 = from.clear + 0.5, s1 = Math.max(s0, e.len - stopDist(to)), pts = [];
  for (let s = s0; s < s1; s += 3) { const p = along(e, from, s, LANE); pts.push({ x: p.x, z: p.z }); }
  const p = along(e, from, s1, LANE);
  pts.push({ x: p.x, z: p.z, stop: true, node: to, edge: e, phase: to.ctrl === 'light' ? phaseOf(e, to) : null });
  return pts;
}
// atravessar o cruzamento (curva suave) ou dar a volta à rotunda
function turnPath(n, eIn, eOut) {
  const a = along(eIn, n, stopDist(n), -LANE), b = along(eOut, n, n.clear + 0.5, LANE), pts = [];
  if (n.ctrl === 'round') {
    const ang = (p) => Math.atan2(p.z - n.z, p.x - n.x);
    const a0 = ang(a) - 0.25, a1 = ang(b) + 0.25;
    let D = a0 - a1; while (D <= 0.3) D += Math.PI * 2; while (D > Math.PI * 2 + 0.3) D -= Math.PI * 2;
    const steps = Math.ceil(D / 0.3);
    for (let k = 0; k <= steps; k++) { const t = a0 - (D * k) / steps; pts.push({ x: n.x + Math.cos(t) * RING_LANE, z: n.z + Math.sin(t) * RING_LANE }); }
  } else {
    const k = hyp(b.x - a.x, b.z - a.z) * 0.4;
    const c1x = a.x - a.dx * k, c1z = a.z - a.dz * k, c2x = b.x - b.dx * k, c2z = b.z - b.dz * k;
    for (let i = 1; i < 8; i++) {
      const t = i / 8, u = 1 - t;
      pts.push({ x: u * u * u * a.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.x, z: u * u * u * a.z + 3 * u * u * t * c1z + 3 * u * t * t * c2z + t * t * t * b.z });
    }
  }
  pts.push({ x: b.x, z: b.z, clearNode: n });
  return pts;
}
function focusPos() { return hero.active ? hero : player ? player.body.position : null; }
function chooseNext(v, n) {
  let opts = n.edges.filter(e => e !== v.edge);
  if (!opts.length) opts = n.edges;
  if (v.kind === 'robber') {
    // o ladrão foge para longe da polícia (com um bocadinho de sorte)
    const fp = focusPos();
    if (fp) {
      let best = opts[0], bs = -Infinity;
      for (const e of opts) { const o = other(e, n), s = hyp(o.x - fp.x, o.z - fp.z) + Math.random() * 60; if (s > bs) { bs = s; best = e; } }
      return best;
    }
  }
  return pick(opts);
}
function planNext(v) {
  const n = v.to, next = chooseNext(v, n);
  v.path.push(...turnPath(n, v.edge, next), ...lanePath(next, n));
  v.from = n; v.to = other(next, n); v.edge = next;
}
const COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#f06292', '#8d6e63', '#ffffff', '#455a64', '#c0c4c8'];
function spawnAICar(kind = 'car', nearNode = null) {
  const fp = focusPos();
  for (let tries = 0; tries < 30; tries++) {
    const e = nearNode ? pick(nearNode.edges) : pick(edges);
    const from = nearNode ? nearNode : Math.random() < 0.5 ? e.a : e.b;
    const path = lanePath(e, from);
    if (path.length < 2) continue;
    const idx = nearNode ? 0 : Math.floor(Math.random() * (path.length - 1));
    const p = path[idx], q = path[idx + 1];
    if (vehicles.some(o => hyp(o.body.position.x - p.x, o.body.position.z - p.z) < 10)) continue;
    if (!nearNode && fp && tries < 25 && hyp(fp.x - p.x, fp.z - p.z) < 20) continue;
    const v = makeVehicle(kind, p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z), pick(COLORS));
    v.ai = true; v.edge = e; v.from = from; v.to = other(e, from); v.path = path.slice(idx + 1);
    v.cruise = kind === 'robber' ? 15 : 8 + Math.random() * 3;
    return v;
  }
  return null;
}
function aiThink(v, dt, t) {
  const b = v.body;
  if (v.stunned > 0) { v.stunned -= dt; b.angularVelocity.x = b.angularVelocity.z = 0; return; }
  if (v.caught) { driveBody(v, 0, 0, 20, dt, 6); return; }
  if (!v.path.length) planNext(v);
  const f = forwardOf(b), look = Math.max(3.2, Math.abs(v.speed) * 0.45);
  // avançar os pontos que já ficaram para trás
  while (v.path.length > 1 && !v.path[0].stop) {
    const p = v.path[0], dx = p.x - b.position.x, dz = p.z - b.position.z, d = hyp(dx, dz);
    if (d < look || (d < 10 && dx * f.x + dz * f.z < 0)) {
      if (p.clearNode && p.clearNode.busy === v) p.clearNode.busy = null;
      v.path.shift();
    } else break;
  }
  const wp = v.path[0];
  const dx = wp.x - b.position.x, dz = wp.z - b.position.z, dist = hyp(dx, dz);
  let target = v.cruise;
  const yaw = yawOf(b), diff = wrapAngle(Math.atan2(dx, dz) - yaw);
  let mustStop = false;
  if (wp.stop) {
    const n = wp.node;
    if (v.kind !== 'robber') {
      if (n.ctrl === 'light') { const st = lightState(wp.phase, t); mustStop = st === 'r' || (st === 'y' && dist > 5); }
      else if (n.ctrl === 'stop') mustStop = v.wait < 1.0 || (n.busy && n.busy !== v && t - n.busyT < 6 && v.wait < 6);
    }
    if (n.ctrl === 'round' && dist < 14) target = Math.min(target, 6);
    if (mustStop && dist < 16) target = Math.min(target, Math.max(0, (dist - 0.6) * 1.0));
    if (mustStop && dist < 1.6 && Math.abs(v.speed) < 0.8) { target = 0; v.wait += dt; }
    const behind = dx * f.x + dz * f.z < 0;
    if (mustStop && behind) target = 0;
    if (!mustStop && (dist < Math.max(2.5, look * 0.7) || (behind && dist < 8))) {
      v.wait = 0; v.path.shift();
      if (n.ctrl === 'stop') { n.busy = v; n.busyT = t; }
      planNext(v);
    }
  }
  // não bater no carro da frente (o ladrão não se importa)
  if (v.kind !== 'robber') {
    for (const o of vehicles) {
      if (o === v) continue;
      const ox = o.body.position.x - b.position.x, oz = o.body.position.z - b.position.z;
      if (Math.abs(ox) > 14 || Math.abs(oz) > 14) continue;
      const ahead = ox * f.x + oz * f.z, side = Math.abs(ox * f.z - oz * f.x);
      if (ahead > 0 && ahead < 11 && side < 2.6) target = Math.min(target, Math.max(0, (ahead - 6) * 1.2));
    }
    // nem nos peões que estão a atravessar, nem no herói a pé
    for (const p of peds) {
      if (!p.cross || !p.cross.road) continue;
      const ox = p.x - b.position.x, oz = p.z - b.position.z;
      const ahead = ox * f.x + oz * f.z, side = Math.abs(ox * f.z - oz * f.x);
      if (ahead > 0 && ahead < 10 && side < 3) target = 0;
    }
    if (hero.active && hero.y < 2) {
      const ox = hero.x - b.position.x, oz = hero.z - b.position.z;
      const ahead = ox * f.x + oz * f.z, side = Math.abs(ox * f.z - oz * f.x);
      if (ahead > 0 && ahead < 11 && side < 2.8) target = Math.min(target, Math.max(0, (ahead - 4) * 1.0));
    }
  }
  if (Math.abs(diff) > 0.5) target = Math.min(target, v.kind === 'robber' ? 9 : 5);
  driveBody(v, target, clamp(diff * 3, -2.2, 2.2), v.kind === 'robber' ? 9 : 5, dt, 8);
}
// ============================================================
// Partículas (fogo, fumo, água) — shader simples com tamanho e transparência
// ============================================================
class Particles {
  constructor(max, blending, texSoft = true) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.kind = new Uint8Array(max); this.data = new Float32Array(max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uH: { value: innerHeight } },
      vertexShader: `attribute vec4 pcolor; attribute float psize; varying vec4 vC; uniform float uH;
        void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = psize * projectionMatrix[1][1] * uH * 0.5 / max(0.1, -mv.z); }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
        if (r > 0.5) discard; float a = ${texSoft ? '1.0 - smoothstep(0.0, 0.5, r)' : '1.0 - smoothstep(0.4,0.5,r)'};
        gl_FragColor = vec4(vC.rgb, vC.a * a); }`,
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, r, g, b, a, kind = 0) {
    if (this.n >= this.max) return -1;
    const i = this.n++;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([r, g, b, a], i * 4);
    this.size[i] = size; this.life[i] = life; this.maxLife[i] = life; this.kind[i] = kind; this.data[i * 4] = size; this.data[i * 4 + 1] = a;
    return i;
  }
  kill(i) {
    const j = --this.n;
    if (i !== j) {
      this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3);
      this.col.copyWithin(i * 4, j * 4, j * 4 + 4); this.data.copyWithin(i * 4, j * 4, j * 4 + 4);
      this.size[i] = this.size[j]; this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.kind[i] = this.kind[j];
    }
  }
  update(dt, gravity, grow, onEach) {
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const k = this.life[i] / this.maxLife[i];
      this.vel[i * 3 + 1] += gravity * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.data[i * 4] * (1 + (1 - k) * grow);
      this.col[i * 4 + 3] = this.data[i * 4 + 1] * k;
      if (onEach && onEach(i)) { this.kill(i); continue; }
      if (this.pos[i * 3 + 1] < 0) { this.pos[i * 3 + 1] = 0; this.vel[i * 3 + 1] *= -0.2; }
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = this.geo.attributes.pcolor.needsUpdate = this.geo.attributes.psize.needsUpdate = true;
  }
}
const firePS = new Particles(LOW ? 900 : 1400, THREE.NormalBlending);
const smokePS = new Particles(LOW ? 220 : 400, THREE.NormalBlending);
const waterPS = new Particles(LOW ? 400 : 700, THREE.NormalBlending, true);
addEventListener('resize', () => { for (const p of [firePS, smokePS, waterPS]) p.mat.uniforms.uH.value = innerHeight; });

// ============================================================
// Peões (bonecos estilo Lego) a andar pelos passeios de todas as ruas
// ============================================================
const PED_N = LOW ? 30 : 48;
const peds = [];
const pedMat = () => new THREE.MeshStandardMaterial({ roughness: 0.85 });
const legGeo = new THREE.BoxGeometry(0.17, 0.86, 0.2); legGeo.translate(0, -0.43, 0);
const armGeo = new THREE.BoxGeometry(0.12, 0.64, 0.14); armGeo.translate(0, -0.3, 0);
const torsoGeo = new THREE.BoxGeometry(0.44, 0.62, 0.25);
const headGeo = new THREE.SphereGeometry(0.115, 12, 10); headGeo.scale(1, 1.15, 1);
const hairGeo = new THREE.SphereGeometry(0.122, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); hairGeo.scale(1, 1.15, 1);
const pedTorso = new THREE.InstancedMesh(torsoGeo, pedMat(), PED_N);
const pedHead = new THREE.InstancedMesh(headGeo, pedMat(), PED_N);
const pedHair = new THREE.InstancedMesh(hairGeo, pedMat(), PED_N);
const pedLegs = new THREE.InstancedMesh(legGeo, pedMat(), PED_N * 2);
const pedArms = new THREE.InstancedMesh(armGeo, pedMat(), PED_N * 2);
[pedTorso, pedHead, pedHair, pedLegs, pedArms].forEach(m => { m.castShadow = true; m.frustumCulled = false; scene.add(m); });
const tmpC = new THREE.Color();
const SKIN = ['#f1c9a5', '#e0ac85', '#c68a5f', '#8d5a3b', '#5c3a26', '#f6d7bd'];
const HAIR = ['#1b1410', '#3b2a1e', '#6b4a2e', '#a8783e', '#d8c08a', '#777777'];
const SHIRTS = ['#c0392b', '#2e5c8a', '#3d7a4a', '#e0b23a', '#6b4c8a', '#e07b39', '#1f8a8a', '#ecebe6', '#2c2f33', '#b5487a'];
const PANTS = ['#1f2a44', '#2b2b2b', '#4a3b2c', '#3e5f8a', '#7a7466', '#1c1c1c'];
const sideEnds = (e) => [e.a.clear, e.len - e.b.clear];
for (let i = 0; i < PED_N; i++) {
  const e = pick(edges), [lo, hi] = sideEnds(e);
  const p = { e, side: Math.random() < 0.5 ? 1 : -1, s: lo + Math.random() * Math.max(1, hi - lo), dir: Math.random() < 0.5 ? 1 : -1,
    speed: 1.1 + Math.random() * 0.6, off: 0, jump: 0, phase: Math.random() * 6, x: 0, z: 0, yaw: 0, cross: null,
    h: 0.92 + Math.random() * 0.14, pause: 0, wave: 0 };
  const q = along(e, e.a, p.s, p.side * WALK); p.x = q.x; p.z = q.z;
  peds.push(p);
  const shirt = pick(SHIRTS), skin = pick(SKIN), pants = pick(PANTS);
  pedTorso.setColorAt(i, tmpC.set(shirt));
  pedHead.setColorAt(i, tmpC.set(skin));
  pedHair.setColorAt(i, tmpC.set(pick(HAIR)));
  pedLegs.setColorAt(i * 2, tmpC.set(pants)); pedLegs.setColorAt(i * 2 + 1, tmpC.set(pants));
  pedArms.setColorAt(i * 2, tmpC.set(shirt)); pedArms.setColorAt(i * 2 + 1, tmpC.set(shirt));
}
// peões atravessam quando o semáforo dos carros daquela rua está vermelho (no STOP, os carros esperam)
function pedCanCross(e, n, t) {
  if (n.ctrl !== 'light') return true;
  const ph = phaseOf(e, n), p = t % LIGHT_CYCLE;
  return lightState(ph, t) === 'r' && (ph === 'X' ? LIGHT_CYCLE - p : 9 - p) > 4;
}
// chegou ao fim do passeio: virar a esquina ou atravessar a rua na passadeira
function pedCorner(p, n, t) {
  const cur = { x: p.x, z: p.z };
  let best = null, bd = Infinity;
  for (const e2 of n.edges) for (const side of [1, -1]) {
    if (e2 === p.e) continue;
    const s2 = n === e2.a ? e2.a.clear : e2.len - e2.b.clear;
    const q = along(e2, e2.a, s2, side * WALK), d = hyp(q.x - cur.x, q.z - cur.z);
    if (d < bd) { bd = d; best = { e: e2, side, s: s2, dir: n === e2.a ? 1 : -1, x: q.x, z: q.z }; }
  }
  if (isCrossing(n) && (Math.random() < 0.45 || !best) && pedCanCross(p.e, n, t)) {
    const sc = n === p.e.a ? p.e.a.clear + 1.5 : p.e.len - p.e.b.clear - 1.5;
    const a = along(p.e, p.e.a, sc, p.side * WALK), b = along(p.e, p.e.a, sc, -p.side * WALK);
    p.cross = { ax: p.x, az: p.z, bx: b.x, bz: b.z, mx: a.x, mz: a.z, u: 0, len: hyp(b.x - p.x, b.z - p.z) + 0.01, road: true,
      then: { e: p.e, side: -p.side, s: sc, dir: -p.dir } };
    return;
  }
  if (!best) { p.dir = -p.dir; return; }
  p.cross = { ax: p.x, az: p.z, bx: best.x, bz: best.z, u: 0, len: bd + 0.01, road: false, then: best };
}
let greetCD = 0;
const GREET = ['Olá!', 'Bom dia!', 'Olá, herói!', 'Que fixe!', 'Viva!'];
function updatePeds(dt, t) {
  const pp = player && !hero.active ? player.body.position : null;
  greetCD -= dt;
  for (let i = 0; i < PED_N; i++) {
    const p = peds[i];
    let nx = p.x, nz = p.z, moving = true;
    // o herói a pé: os peões param, olham e acenam
    if (hero.active && hyp(hero.x - p.x, hero.z - p.z) < 2.3 && !(p.cross && p.cross.road)) {
      if (p.pause <= 0 && greetCD <= 0) { greetCD = 4; say(pick(GREET)); p.jump = 0.5; }
      p.pause = 1.5; p.wave = 1.5;
    }
    if (p.pause > 0) {
      p.pause -= dt; p.wave -= dt; moving = false;
      if (hero.active) p.yaw = Math.atan2(hero.x - p.x, hero.z - p.z);
    } else if (p.cross) {
      const c = p.cross; c.u += (p.speed * (c.road ? 1.5 : 1) * dt) / c.len;
      nx = c.ax + (c.bx - c.ax) * Math.min(1, c.u); nz = c.az + (c.bz - c.az) * Math.min(1, c.u);
      if (c.u >= 1) { Object.assign(p, { e: c.then.e, side: c.then.side, s: c.then.s, dir: c.then.dir }); p.cross = null; }
    } else {
      p.s += p.dir * p.speed * dt;
      const [lo, hi] = sideEnds(p.e);
      if (p.dir > 0 && p.s >= hi) { p.s = hi; pedCorner(p, p.e.b, t); }
      else if (p.dir < 0 && p.s <= lo) { p.s = lo; pedCorner(p, p.e.a, t); }
      // fugir de carros que vêm para o passeio
      let danger = false;
      if (pp && Math.abs(pp.x - p.x) < 8 && Math.abs(pp.z - p.z) < 8 && hyp(pp.x - p.x, pp.z - p.z) < 7) danger = true;
      p.off += ((danger ? 2.2 : 0) - p.off) * Math.min(1, dt * 6);
      if (danger && p.jump <= 0) p.jump = 0.5;
      if (!p.cross) { const q = along(p.e, p.e.a, p.s, p.side * (WALK + p.off)); nx = q.x; nz = q.z; }
    }
    if (p.jump > 0) p.jump -= dt;
    const dx = nx - p.x, dz = nz - p.z;
    if (moving && Math.abs(dx) + Math.abs(dz) > 1e-4) p.yaw = Math.atan2(dx, dz);
    p.x = nx; p.z = nz;
    if (moving) p.phase += dt * p.speed * 6; else p.phase *= 0.9;
    const hop = p.jump > 0 ? Math.sin((p.jump / 0.5) * Math.PI) * 0.7 : 0;
    const swing = moving ? Math.sin(p.phase) * 0.55 : 0, bob = moving ? Math.abs(Math.cos(p.phase)) * 0.04 : 0;
    const s = p.h, base = hop + bob;
    dummy.scale.set(s, s, s);
    dummy.position.set(p.x, base + 1.21 * s, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.updateMatrix();
    pedTorso.setMatrixAt(i, dummy.matrix);
    dummy.position.y = base + 1.66 * s; dummy.updateMatrix(); pedHead.setMatrixAt(i, dummy.matrix); pedHair.setMatrixAt(i, dummy.matrix);
    const cos = Math.cos(p.yaw), sin = Math.sin(p.yaw);
    for (const k of [0, 1]) {
      const sx = (k ? 0.11 : -0.11) * s;
      dummy.position.set(p.x + cos * sx, base + 0.9 * s, p.z - sin * sx);
      dummy.rotation.set((k ? swing : -swing), p.yaw, 0, 'YXZ'); dummy.updateMatrix(); pedLegs.setMatrixAt(i * 2 + k, dummy.matrix);
      const ax = (k ? 0.29 : -0.29) * s;
      dummy.position.set(p.x + cos * ax, base + 1.5 * s, p.z - sin * ax);
      const armRot = p.wave > 0 && k === 0 ? -Math.PI * 0.85 + Math.sin(t * 14) * 0.3 : (k ? -swing : swing) * 0.8;
      dummy.rotation.set(armRot, p.yaw, 0, 'YXZ'); dummy.updateMatrix(); pedArms.setMatrixAt(i * 2 + k, dummy.matrix);
    }
    dummy.scale.set(1, 1, 1);
  }
  pedTorso.instanceMatrix.needsUpdate = pedHead.instanceMatrix.needsUpdate = pedHair.instanceMatrix.needsUpdate = pedLegs.instanceMatrix.needsUpdate = pedArms.instanceMatrix.needsUpdate = true;
}

// ============================================================
// A pé! O herói (polícia ou bombeiro) sai do carro, anda, salta e interage
// ============================================================
const hero = { active: false, x: 0, y: 0, z: 0, vy: 0, yaw: 0, speed: 0, onGround: true, phase: 0, mesh: null, kind: '', standOn: null, kickCD: 0 };
const RUN = 6.2, JUMP_V = 9.6, HERO_G = 26, HERO_R = 0.38;
function makeHeroMesh(kind) {
  const g = new THREE.Group();
  const M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.7 }, o));
  const police = kind === 'police';
  const shirt = M(police ? '#1f3f8f' : '#b71c1c'), pants = M(police ? '#1a2340' : '#2b2b2b'), skin = M('#f1c9a5');
  const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  add(new THREE.BoxGeometry(0.5, 0.66, 0.3), shirt, 0, 1.22, 0);
  if (police) {
    add(new THREE.BoxGeometry(0.52, 0.08, 0.32), M('#111'), 0, 0.93, 0); // cinto
    add(new THREE.BoxGeometry(0.1, 0.12, 0.02), M('#ffd54f', { metalness: 0.8, roughness: 0.3 }), -0.13, 1.38, 0.16); // crachá
  } else {
    for (const y of [1.0, 1.32]) add(new THREE.BoxGeometry(0.52, 0.06, 0.32), M('#fdd835', { emissive: '#4a3d00' }), 0, y, 0); // faixas refletoras
  }
  add(new THREE.SphereGeometry(0.15, 16, 12), skin, 0, 1.7, 0).scale.set(1, 1.1, 1);
  for (const sx of [-0.055, 0.055]) add(new THREE.SphereGeometry(0.022, 8, 6), M('#111'), sx, 1.73, 0.135);
  if (police) {
    add(new THREE.CylinderGeometry(0.17, 0.16, 0.12, 16), M('#1a2340'), 0, 1.86, 0);
    add(new THREE.BoxGeometry(0.26, 0.03, 0.14), M('#111'), 0, 1.81, 0.14);
    add(new THREE.BoxGeometry(0.08, 0.06, 0.01), M('#ffd54f', { metalness: 0.8 }), 0, 1.87, 0.17);
  } else {
    add(new THREE.SphereGeometry(0.185, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M('#fdd835', { roughness: 0.35 }), 0, 1.78, 0);
    add(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 18), M('#fdd835', { roughness: 0.35 }), 0, 1.78, -0.02);
  }
  const limb = (x, y, w, h, d, mat, handMat) => {
    const piv = new THREE.Group(); piv.position.set(x, y, 0); g.add(piv);
    add(new THREE.BoxGeometry(w, h, d), mat, 0, -h / 2, 0, piv);
    if (handMat) add(new THREE.SphereGeometry(0.07, 8, 6), handMat, 0, -h - 0.02, 0, piv);
    return piv;
  };
  const legs = [limb(-0.12, 0.92, 0.19, 0.9, 0.22, pants), limb(0.12, 0.92, 0.19, 0.9, 0.22, pants)];
  const arms = [limb(-0.32, 1.5, 0.13, 0.62, 0.15, shirt, skin), limb(0.32, 1.5, 0.13, 0.62, 0.15, shirt, skin)];
  for (const l of legs) add(new THREE.BoxGeometry(0.2, 0.1, 0.3), M('#111'), 0, -0.88, 0.04, l); // sapatos
  g.userData = { legs, arms };
  g.visible = false; scene.add(g);
  return g;
}
const heroMeshes = {};
function heroMeshFor(kind) { return heroMeshes[kind] || (heroMeshes[kind] = makeHeroMesh(kind)); }

// --- Joystick no ecrã (tablet) ---
const joy = { active: false, x: 0, y: 0, id: null };
{
  const el = ui.joy, knob = ui.knob;
  const setFrom = (e) => {
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, max = r.width * 0.4;
    let dx = e.clientX - cx, dy = e.clientY - cy; const d = hyp(dx, dy);
    if (d > max) { dx *= max / d; dy *= max / d; }
    joy.x = dx / max; joy.y = dy / max;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); audio(); joy.active = true; joy.id = e.pointerId; el.setPointerCapture?.(e.pointerId); setFrom(e); });
  el.addEventListener('pointermove', (e) => { if (joy.active && e.pointerId === joy.id) setFrom(e); });
  const end = () => { joy.active = false; joy.x = joy.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
}

const _qp = [], _camDir2 = new THREE.Vector3();
let ouchCD = 0;
function heroJump() { if (hero.active && hero.onGround) { hero.vy = JUMP_V; hero.onGround = false; tone(420, 0.18, 'triangle', 0.07, 0, 760); } }
function updateHero(dt) {
  if (!hero.active) return;
  ouchCD -= dt; hero.kickCD -= dt;
  // movimento: teclado (virar + andar) ou joystick (na direção do ecrã)
  let speed = 0;
  const kUp = keys.has('up'), kDown = keys.has('down'), kL = keys.has('left'), kR = keys.has('right');
  const jm = hyp(joy.x, joy.y);
  if (joy.active && jm > 0.15) {
    camera.getWorldDirection(_camDir2);
    const fl = hyp(_camDir2.x, _camDir2.z) || 1, Fx = _camDir2.x / fl, Fz = _camDir2.z / fl;
    const wx = Fx * -joy.y + -Fz * joy.x, wz = Fz * -joy.y + Fx * joy.x;
    const want = Math.atan2(wx, wz);
    hero.yaw += clamp(wrapAngle(want - hero.yaw), -dt * 12, dt * 12);
    speed = RUN * Math.min(1, jm);
  } else {
    hero.yaw += ((kL ? 1 : 0) - (kR ? 1 : 0)) * 2.8 * dt;
    speed = kUp ? RUN : kDown ? -2.6 : 0;
  }
  hero.speed += (speed - hero.speed) * Math.min(1, dt * 10);
  hero.x += Math.sin(hero.yaw) * hero.speed * dt; hero.z += Math.cos(hero.yaw) * hero.speed * dt;
  // levado pelo carro onde está de pé
  if (hero.standOn && vehicles.includes(hero.standOn)) { const v = hero.standOn.body.velocity; hero.x += v.x * dt; hero.z += v.z * dt; }
  hero.vy -= HERO_G * dt; hero.y += hero.vy * dt;
  // chão, bancos, peças de Lego e tejadilhos de carros
  let ground = 0; hero.standOn = null;
  for (const P of pGrid.query(hero.x, hero.z, 3, _qp)) {
    const [lx, lz] = toLocal(P, hero.x, hero.z);
    if (Math.abs(lx) > P.hw + HERO_R || Math.abs(lz) > P.hd + HERO_R) continue;
    if (P.top <= hero.y + 0.45 && Math.abs(lx) < P.hw + 0.15 && Math.abs(lz) < P.hd + 0.15) ground = Math.max(ground, P.top);
    else if (P.top > hero.y + 0.45) pushOutRect(P, lx, lz);
  }
  for (const v of vehicles) {
    const b = v.body, dx = hero.x - b.position.x, dz = hero.z - b.position.z;
    if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue;
    const f = forwardOf(b), lx = dx * f.z - dz * f.x, lz = dx * f.x + dz * f.z, hw = v.w / 2, hl = v.l / 2, top = b.position.y + v.h / 2;
    if (Math.abs(lx) > hw + HERO_R || Math.abs(lz) > hl + HERO_R) continue;
    if (hero.y >= top - 0.5 && Math.abs(lx) < hw + 0.1 && Math.abs(lz) < hl + 0.1) { if (top > ground) { ground = top; hero.standOn = v; } continue; }
    // empurrado para o lado
    const ex = hw + HERO_R - Math.abs(lx), ez = hl + HERO_R - Math.abs(lz);
    let px = 0, pz = 0; if (ex < ez) px = Math.sign(lx || 1) * ex; else pz = Math.sign(lz || 1) * ez;
    hero.x += px * f.z + pz * f.x; hero.z += -px * f.x + pz * f.z;
    if (Math.abs(v.speed) > 3 && ouchCD <= 0) { ouchCD = 1; hero.vy = 6; hero.onGround = false; tone(700, 0.15, 'square', 0.05, 0, 300); }
  }
  if (hero.y <= ground) { hero.y = ground; hero.vy = 0; hero.onGround = true; } else hero.onGround = hero.y - ground < 0.05;
  // paredes, árvores, postes
  for (let k = 0; k < 2; k++) { const d = circlePush(hero.x, hero.z, HERO_R, false); if (d <= 0) break; hero.x += _push.x; hero.z += _push.z; }
  // peões não deixam atravessar
  for (const p of peds) { const dx = hero.x - p.x, dz = hero.z - p.z, d = hyp(dx, dz); if (d < 0.7 && d > 1e-4) { hero.x += (dx / d) * (0.7 - d); hero.z += (dz / d) * (0.7 - d); } }
  // dar pontapés nos cones e caixotes
  for (const pr of props) {
    const b = pr.body, dx = b.position.x - hero.x, dz = b.position.z - hero.z, d = hyp(dx, dz);
    if (d < (pr.kind === 'bin' ? 1.0 : 0.75) && hero.y < 1 && d > 1e-4) {
      if (Math.abs(hero.speed) > 1 && hero.kickCD <= 0) {
        hero.kickCD = 0.4; b.wakeUp();
        b.velocity.set((dx / d) * (pr.kind === 'bin' ? 4 : 7), 3, (dz / d) * (pr.kind === 'bin' ? 4 : 7));
        sfx.bonk();
      }
      hero.x -= (dx / d) * 0.05; hero.z -= (dz / d) * 0.05;
    }
  }
  hero.x = clamp(hero.x, -WALL + 1.5, WALL - 1.5); hero.z = clamp(hero.z, -WALL + 1.5, WALL - 1.5);
  // animação
  const m = hero.mesh, { legs, arms } = m.userData;
  hero.phase += dt * Math.abs(hero.speed) * 2.2;
  const sw = Math.sin(hero.phase) * Math.min(1, Math.abs(hero.speed) / 3) * 0.8;
  if (!hero.onGround) { legs[0].rotation.x = -0.5; legs[1].rotation.x = 0.3; arms[0].rotation.x = arms[1].rotation.x = -2.6; }
  else if (heroSpray > 0) { legs[0].rotation.x = legs[1].rotation.x = 0; arms[0].rotation.x = arms[1].rotation.x = -1.4; }
  else { legs[0].rotation.x = sw; legs[1].rotation.x = -sw; arms[0].rotation.x = -sw * 0.8; arms[1].rotation.x = sw * 0.8; }
  m.position.set(hero.x, hero.y + (hero.onGround ? Math.abs(Math.cos(hero.phase)) * 0.05 * Math.min(1, Math.abs(hero.speed) / 3) : 0), hero.z);
  m.rotation.y = hero.yaw;
}
function pushOutRect(P, lx, lz) {
  const ex = P.hw + HERO_R - Math.abs(lx), ez = P.hd + HERO_R - Math.abs(lz);
  let px = 0, pz = 0; if (ex < ez) px = Math.sign(lx || 1) * ex; else pz = Math.sign(lz || 1) * ez;
  hero.x += px * P.c + pz * P.s; hero.z += -px * P.s + pz * P.c;
}
let heroSpray = 0;
function exitVehicle() {
  if (!player || hero.active) return;
  const b = player.body, f = forwardOf(b);
  b.velocity.set(0, 0, 0); player.speed = 0;
  hero.mesh = heroMeshFor(player.kind);
  // sair pela porta do condutor (lado esquerdo); se houver parede, pelo outro lado
  for (const sgn of [1, -1]) {
    hero.x = b.position.x + f.z * sgn * (player.w / 2 + 0.7) + f.x * (player.kind === 'fire' ? 2.2 : 0.4);
    hero.z = b.position.z - f.x * sgn * (player.w / 2 + 0.7) + f.z * (player.kind === 'fire' ? 2.2 : 0.4);
    if (circlePush(hero.x, hero.z, HERO_R, false) < 0.05) break;
  }
  hero.y = 0; hero.vy = 0; hero.yaw = yawOf(b); hero.speed = 0; hero.active = true; hero.onGround = true;
  hero.mesh.visible = true; camYaw = hero.yaw;
  tone(300, 0.08, 'square', 0.05); tone(200, 0.1, 'square', 0.05, 0.08);
  if (!save.walkTip) { save.walkTip = 1; persist(); banner(isTouch ? 'Usa o círculo para andar e ⤴️ para saltar!' : 'Setas para andar, Espaço para saltar, E para entrar', 4); }
  else banner(pick(['A pé! 🚶', 'Vamos explorar! 🚶', 'Apanha moedas! 🪙']), 1.6);
  setControls();
}
function enterVehicle() {
  if (!player || !hero.active || !nearCar()) return;
  hero.active = false; hero.mesh.visible = false;
  tone(200, 0.08, 'square', 0.05); tone(300, 0.1, 'square', 0.05, 0.08);
  setControls();
}
function nearCar() {
  if (!player) return false;
  const b = player.body; return hyp(hero.x - b.position.x, hero.z - b.position.z) < Math.max(4.5, player.l / 2 + 2);
}
function toggleDoor() { if (!player) return; if (hero.active) enterVehicle(); else exitVehicle(); }

// ---------- Moedas para apanhar a pé ----------
const coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.1, 24); coinGeo.rotateX(Math.PI / 2);
const coinMesh = new THREE.InstancedMesh(coinGeo, new THREE.MeshStandardMaterial({ color: '#ffcc00', metalness: 0.9, roughness: 0.25, emissive: '#5a3c00', emissiveIntensity: 0.6 }), coinSpots.length);
coinMesh.castShadow = true; scene.add(coinMesh);
const coins = coinSpots.map(([x, y, z]) => ({ x, y, z, taken: false }));
function updateCoins(dt, t) {
  let left = 0;
  coins.forEach((c, i) => {
    if (!c.taken && hero.active && hyp(hero.x - c.x, hero.z - c.z) < 1.0 && Math.abs(hero.y + 0.9 - c.y) < 1.1) { c.taken = true; addCoin(); }
    if (!c.taken) left++;
    dummy.position.set(c.x, c.y + Math.sin(t * 2 + i) * 0.12, c.z); dummy.rotation.set(0, t * 2.5 + i, 0);
    dummy.scale.setScalar(c.taken ? 0.0001 : 1); dummy.updateMatrix(); coinMesh.setMatrixAt(i, dummy.matrix);
  });
  coinMesh.instanceMatrix.needsUpdate = true;
  if (!left && coins.length) { coins.forEach(c => { c.taken = false; }); banner('Apareceram moedas novas! 🪙', 2.5); }
}

// ============================================================
// Caixotes do lixo e cones (empurráveis, com física)
// ============================================================
const props = [];
const binGeo = new THREE.CylinderGeometry(0.55, 0.45, 1.3, 10);
const binMat = new THREE.MeshStandardMaterial({ color: '#2e7d32', roughness: 0.6 });
const binLidMat = new THREE.MeshStandardMaterial({ color: '#1b5e20', roughness: 0.6 });
for (const [x, z] of binSpots) {
  const m = new THREE.Group();
  const c = new THREE.Mesh(binGeo, binMat); c.castShadow = !LOW; m.add(c);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 1.15), binLidMat); lid.position.y = 0.7; m.add(lid);
  scene.add(m);
  const b = new CANNON.Body({ mass: 25, material: matProp, shape: new CANNON.Box(new CANNON.Vec3(0.55, 0.65, 0.55)), linearDamping: 0.3, angularDamping: 0.3 });
  b.position.set(x, 0.66, z); b.allowSleep = true; b.sleepSpeedLimit = 0.3; b.sleep();
  world.addBody(b);
  props.push({ kind: 'bin', body: b, mesh: m, home: [x, z] });
}
const coneGeo = new THREE.ConeGeometry(0.35, 0.9, 12);
const coneMat = new THREE.MeshStandardMaterial({ color: '#ff6d00', roughness: 0.5 });
for (let i = 0; i < 6; i++) {
  // grupos de cones (obras) encostados à berma
  const e = rpick(edges.filter(e => e.len > 40)), side = rnd() < 0.5 ? 1 : -1, s = e.a.clear + 10 + rnd() * (e.len - e.a.clear - e.b.clear - 20);
  for (let k = 0; k < 3; k++) {
    const p = along(e, e.a, s + k * 2.2, side * (R / 2 - 0.7));
    const m = new THREE.Mesh(coneGeo, coneMat); m.castShadow = !LOW; scene.add(m);
    const b = new CANNON.Body({ mass: 3, material: matProp, shape: new CANNON.Box(new CANNON.Vec3(0.3, 0.45, 0.3)), linearDamping: 0.3, angularDamping: 0.3 });
    b.position.set(p.x, 0.46, p.z); b.allowSleep = true; b.sleep(); world.addBody(b);
    props.push({ kind: 'cone', body: b, mesh: m, home: [p.x, p.z] });
  }
}
function syncProps() {
  for (const p of props) {
    if (p.body.sleepState === CANNON.Body.SLEEPING && p.synced) continue;
    p.mesh.position.copy(p.body.position); p.mesh.quaternion.copy(p.body.quaternion); p.synced = true;
    if (p.body.position.y < -5) { p.body.position.set(p.home[0], 1, p.home[1]); p.body.velocity.setZero(); }
  }
}

// ============================================================
// Estado do jogo
// ============================================================
let mode = 'menu';
let player = null, robber = null;
let fires = [];      // {points:[{x,y,z,hp,r, prop?}], kind}
let timers = [];
const after = (s, fn) => timers.push({ t: s, fn });
const keys = new Set();
let sirenT = 0, catchT = 0, robberHits = 0, crashCD = 0, camYaw = 0;

// trânsito inicial
for (let i = 0; i < (LOW ? 10 : 16); i++) spawnAICar();

// Indicador do objetivo: um feixe de luz por cima do alvo (vê-se por cima dos prédios)
const beaconMat = new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color('#ffd400') }, uT: { value: 0 } },
  vertexShader: `varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uT; varying float vY;
    void main(){ float a = (1.0 - vY) * 0.55 * (0.8 + 0.2 * sin(uT * 6.0 - vY * 20.0)); gl_FragColor = vec4(uColor, a); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
});
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 90, 20, 1, true), beaconMat);
beacon.visible = false; scene.add(beacon);
const ring = new THREE.Mesh(new THREE.RingGeometry(3, 3.6, 32), new THREE.MeshBasicMaterial({ color: '#ffd400', transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false; scene.add(ring);
const guideEl = $('guide'), guideArrow = $('guideArrow'), guideDist = $('guideDist');
const _camDir = new THREE.Vector3();
function updateGuide(target) {
  const fp = focusPos();
  if (!fp || !target) { guideEl.classList.add('hidden'); beacon.visible = false; ring.visible = false; return; }
  const dx = target.x - fp.x, dz = target.z - fp.z, d = hyp(dx, dz);
  camera.getWorldDirection(_camDir);
  const rel = wrapAngle(Math.atan2(dx, dz) - Math.atan2(_camDir.x, _camDir.z));
  guideEl.classList.remove('hidden');
  guideArrow.style.transform = `rotate(${-rel}rad)`;
  guideDist.textContent = d < 15 ? 'Aqui!' : `${Math.round(d / 5) * 5} m`;
  beacon.visible = d > 12; beacon.position.set(target.x, 45, target.z);
  beaconMat.uniforms.uT.value = time;
  beaconMat.uniforms.uColor.value.set(mode === 'fire' ? '#ff6a00' : '#ffd400');
  ring.visible = true; ring.position.set(target.x, 0.06, target.z);
  ring.scale.setScalar(1 + Math.sin(time * 5) * 0.12);
}
function clearMission() {
  for (const f of fires) if (f.char) scene.remove(f.char);
  if (hero.active) { hero.active = false; hero.mesh.visible = false; }
  if (player) removeVehicle(player);
  if (robber) removeVehicle(robber);
  player = null; robber = null; fires = []; timers = []; updateGuide(null);
  fireLight.intensity = 0;
}
function spawnAtStation(kind) {
  const st = kind === 'police' ? policeHQ : fireHQ, e = st.edge, from = st.side > 0 ? e.a : e.b;
  const p = along(e, from, e.len / 2 - 10, LANE);
  return makeVehicle(kind, p.x, p.z, Math.atan2(p.dx, p.dz));
}
function start(m) {
  clearMission();
  mode = m;
  ui.menu.classList.add('hidden'); ui.hud.classList.remove('hidden');
  ui.action.textContent = ui.action2.textContent = m === 'fire' ? '💧' : '📢';
  player = spawnAtStation(m);
  camYaw = yawOf(player.body);
  if (m === 'police') { banner('Há um ladrão em fuga! 🚓', 3); sfx.siren(); after(1.5, spawnRobber); }
  else { banner('Bombeiros, vamos apagar fogos! 🚒', 3); sfx.horn(); after(1.5, spawnFire); }
  player.body.addEventListener('collide', onPlayerCollide);
  setControls();
}
function goMenu() {
  clearMission();
  mode = 'menu';
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  ui.menu.classList.remove('hidden');
  ui.hud.classList.add('hidden'); ui.banner.classList.add('hidden');
  setControls();
  updateStars();
}
// mostra os botões certos: a conduzir ou a pé
function setControls() {
  const inGame = mode !== 'menu', foot = inGame && hero.active;
  ui.left.classList.toggle('hidden', !inGame || foot);
  ui.right.classList.toggle('hidden', !inGame || foot);
  ui.joy.classList.toggle('hidden', !foot);
  ui.foot.classList.toggle('hidden', !foot);
  ui.door.classList.toggle('hidden', !inGame);
  ui.door.textContent = foot ? (player && player.kind === 'fire' ? '🚒' : '🚓') : '🚶';
  ui.door.setAttribute('aria-label', foot ? 'Entrar no carro' : 'Sair do carro');
  ui.help.classList.toggle('hidden', !inGame || isTouch);
  ui.help.textContent = foot ? 'Setas/WASD andar · Espaço saltar · F ' + (mode === 'fire' ? 'água' : 'apito') + ' · E entrar no carro'
    : 'Setas/WASD conduzir · Espaço ' + (mode === 'fire' ? 'água' : 'sirene') + ' · E sair do carro';
  keys.clear();
}
function onPlayerCollide(e) {
  const imp = Math.abs(e.contact.getImpactVelocityAlongNormal());
  const other = e.body.userData;
  if (crashCD <= 0) { if (imp > 2.5) { sfx.crash(imp); crashCD = 0.3; } else if (imp > 0.8) { sfx.bonk(); crashCD = 0.3; } }
  if (other && other.ai && imp > 2) other.stunned = Math.max(other.stunned, Math.min(3, 0.6 + imp * 0.2));
  if (other && other === robber && imp > 1.5 && !robber.caught) {
    robberHits++;
    robber.stunned = 1.0;
    if (robberHits >= 3) catchRobber();
    else banner(robberHits === 1 ? 'Boa! Mais um toque!' : 'Quase! Mais um!', 1.5);
  }
}

// ---------- Polícia ----------
function spawnRobber() {
  if (mode !== 'police') return;
  const fp = focusPos();
  let best = null;
  for (let tries = 0; tries < 40; tries++) {
    const n = pick(nodes);
    if (n.ctrl === 'round') continue;
    if (hyp(n.x - fp.x, n.z - fp.z) > 90) { best = n; break; }
  }
  robber = spawnAICar('robber', best || nodes[0]);
  if (!robber) { after(1, spawnRobber); return; }
  robber.cruise = 12 + Math.min(6, save.stars * 0.3);
  robberHits = 0; catchT = 0;
  banner('Apanha o ladrão! 💰', 2.5);
  sfx.siren();
}
function catchRobber() {
  robber.caught = true;
  addStar();
  banner(pick(['Apanhado! Muito bem! 👮', 'Ladrão na prisão! ⭐', 'Boa, polícia! 🚓']), 3);
  const r = robber;
  after(3, () => { if (robber === r) { removeVehicle(r); robber = null; after(1.5, spawnRobber); } });
}

// ---------- Bombeiros ----------
function spawnFire() {
  if (mode !== 'fire') return;
  const fp = focusPos();
  const far = (x, z) => hyp(x - fp.x, z - fp.z) > 45;
  let fire = null;
  if (Math.random() < 0.5) {
    const choices = props.filter(p => p.kind === 'bin' && far(p.body.position.x, p.body.position.z));
    if (choices.length) {
      const bin = pick(choices);
      fire = { kind: 'bin', points: [{ prop: bin, x: 0, y: 0, z: 0, hp: 1, r: 2.4, size: 1 }] };
      banner('Fogo num caixote do lixo! 🔥', 3);
    }
  }
  if (!fire) {
    // um prédio virado para a rua (a frente é +z local)
    const ok = buildings.filter(b => !b.station && b.h < 30 && roadDist(...toWorld(b, 0, b.hd + 2)) < FRONT + 2);
    const choices = ok.filter(b => far(b.x, b.z));
    const b = pick(choices.length ? choices : ok);
    const pts = [];
    const hs = [2.5, Math.min(b.h * 0.45, 12), Math.min(b.h - 1.5, 20)].filter((y, i, a) => i === 0 || y > a[i - 1] + 2);
    for (const y of hs) for (const lx of [-b.hw * 0.4, b.hw * 0.4]) {
      const [x, z] = toWorld(b, lx, b.hd + 0.3);
      pts.push({ x, y, z, hp: 1, r: 3, size: 2.4 });
    }
    pts.push({ x: b.x, y: b.h + 0.5, z: b.z, hp: 1, r: 4, size: 2.4, roof: true });
    fire = { kind: 'building', points: pts, building: b };
    fire.char = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2 + 0.4, b.h + 0.2, b.hd * 2 + 0.4), burnMat);
    fire.char.position.set(b.x, b.h / 2, b.z); fire.char.rotation.y = b.rot; scene.add(fire.char);
    banner('Um prédio está a arder! 🔥🏢', 3);
  }
  fires.push(fire);
  tone(700, 0.6, 'sawtooth', 0.05, 0, 350); tone(700, 0.6, 'sawtooth', 0.05, 0.7, 350);
}
function firePointPos(p) {
  if (p.prop) { p.x = p.prop.body.position.x; p.y = p.prop.body.position.y + 0.7; p.z = p.prop.body.position.z; }
  return p;
}
function nearestFirePoint() {
  const fp = focusPos(); if (!fp) return null;
  let best = null, bd = Infinity;
  for (const f of fires) for (const p of f.points) {
    if (p.hp <= 0) continue;
    firePointPos(p);
    const d = hyp(p.x - fp.x, p.z - fp.z) + (p.roof ? 6 : 0);
    if (d < bd) { bd = d; best = p; }
  }
  return best ? { p: best, d: bd } : null;
}
function updateFires(dt) {
  let glow = 0, gx = 0, gy = 0, gz = 0;
  for (const f of fires) for (const p of f.points) {
    if (p.hp <= 0) continue;
    firePointPos(p);
    const n = Math.ceil(dt * 40 * p.size * (0.3 + p.hp * 0.7));
    for (let i = 0; i < n; i++) {
      const sp = p.size * (0.6 + p.hp * 0.6);
      firePS.emit(p.x + (Math.random() - 0.5) * sp * 1.4, p.y + Math.random() * 0.4, p.z + (Math.random() - 0.5) * sp * 1.4,
        (Math.random() - 0.5) * 1.2, 2.5 + Math.random() * 2.5 * sp, (Math.random() - 0.5) * 1.2,
        0.5 + Math.random() * 0.5, (1.4 + Math.random()) * sp, 1, 0.25 + Math.random() * 0.55, Math.random() * 0.15, 0.95);
    }
    if (Math.random() < dt * 10 * p.size) smokePS.emit(p.x, p.y + 1.5 * p.size, p.z, (Math.random() - 0.5), 3 + Math.random() * 2, (Math.random() - 0.5),
      2.5, 2.2 * p.size, 0.22, 0.22, 0.24, 0.6);
    glow += p.hp; gx += p.x * p.hp; gy += p.y * p.hp; gz += p.z * p.hp;
  }
  burnMat.emissiveIntensity = 0.2 + Math.random() * 0.25;
  if (glow > 0) { fireLight.position.set(gx / glow, gy / glow + 2, gz / glow); fireLight.intensity = (30 + Math.random() * 15) * Math.min(1, glow); }
  else fireLight.intensity = 0;
}
// água: do canhão do camião, ou da mangueira do bombeiro a pé
function spray(dt) {
  const t = nearestFirePoint();
  let nx, ny, nz, fx, fz, rate = 140, power = 1;
  if (hero.active) {
    fx = Math.sin(hero.yaw); fz = Math.cos(hero.yaw);
    nx = hero.x + fx * 0.6; ny = hero.y + 1.3; nz = hero.z + fz * 0.6; rate = 90; power = 0.8;
  } else {
    const f = forwardOf(player.body); fx = f.x; fz = f.z;
    nx = player.body.position.x + fx * 1.8; ny = player.body.position.y + 2.2; nz = player.body.position.z + fz * 1.8;
  }
  let vx, vy, vz;
  if (t && t.d < 32) { // mira automática no fogo mais perto
    const p = t.p, dx = p.x - nx, dz = p.z - nz, dh = hyp(dx, dz), dy = p.y - ny;
    const T = clamp(dh / 22, 0.35, 1.6);
    vx = dx / T; vz = dz / T; vy = (dy + 0.5 * 18 * T * T) / T;
    if (hero.active) hero.yaw += clamp(wrapAngle(Math.atan2(dx, dz) - hero.yaw), -dt * 6, dt * 6);
  } else { vx = fx * 20 * power; vz = fz * 20 * power; vy = 6; }
  const n = Math.ceil(dt * rate);
  for (let i = 0; i < n; i++) {
    const j = 0.06;
    waterPS.emit(nx, ny, nz, vx * (1 + (Math.random() - 0.5) * j) + (Math.random() - 0.5), vy * (1 + (Math.random() - 0.5) * j), vz * (1 + (Math.random() - 0.5) * j) + (Math.random() - 0.5),
      1.6, 0.35 + Math.random() * 0.25, 0.55, 0.8, 1, 0.85);
  }
  if (Math.random() < dt * 8) noise(0.15, 0.04, 2500);
}
function waterHit(i) {
  const x = waterPS.pos[i * 3], y = waterPS.pos[i * 3 + 1], z = waterPS.pos[i * 3 + 2];
  for (const f of fires) for (const p of f.points) {
    if (p.hp <= 0) continue;
    if (Math.abs(x - p.x) < p.r && Math.abs(z - p.z) < p.r && Math.abs(y - p.y) < p.r + 1) {
      p.hp -= f.kind === 'bin' ? 0.008 : 0.006;
      if (Math.random() < 0.15) smokePS.emit(x, y, z, 0, 2, 0, 1.2, 1.4, 0.9, 0.9, 0.95, 0.5); // vapor
      if (p.hp <= 0) { tone(500, 0.15, 'sine', 0.1, 0, 900); checkFireOut(f); }
      return true;
    }
  }
  return false;
}
function checkFireOut(f) {
  if (f.points.some(p => p.hp > 0)) return;
  if (f.char) scene.remove(f.char);
  fires = fires.filter(x => x !== f);
  addStar();
  banner(pick(['Fogo apagado! 💧', 'Boa, bombeiro! ⭐', 'Salvaste a cidade! 🚒']), 3);
  after(3, () => { spawnFire(); if (save.stars >= 8 && Math.random() < 0.35) after(2, spawnFire); });
}

// ============================================================
// Controlo do jogador e câmara
// ============================================================
function controlPlayer(dt) {
  if (hero.active) { driveBody(player, 0, 0, 30, dt, 12); return; } // carro estacionado
  const up = keys.has('up'), down = keys.has('down'), left = keys.has('left'), right = keys.has('right');
  const isFire = player.kind === 'fire';
  const maxF = isFire ? 15 : 24, maxR = -7;
  let target = 0, accel = isFire ? 7 : 11;
  if (up) target = maxF;
  else if (down) { target = player.speed > 1 ? 0 : maxR; accel = player.speed > 1 ? 26 : 7; }
  else accel = 5; // larga o pedal: vai abrandando
  const steerIn = (left ? 1 : 0) - (right ? 1 : 0);
  const sp = player.speed;
  const turn = (isFire ? 1.25 : 1.8) * clamp(Math.abs(sp) / 5, 0, 1) * Math.sign(sp || 1);
  driveBody(player, target, steerIn * turn, accel, dt, 9);
}
function insideBuilding(x, z, y, m) {
  for (const B of bGrid.query(x, z, m + 1, _qb2)) {
    if (y > B.h + 1) continue;
    const [lx, lz] = toLocal(B, x, z);
    if (Math.abs(lx) < B.hw + m && Math.abs(lz) < B.hd + m) return true;
  }
  return false;
}
const _desired = new THREE.Vector3();
function updateCamera(dt) {
  if (!player) {
    const a = performance.now() / 20000;
    camera.position.set(Math.cos(a) * 180, 100, Math.sin(a) * 180); camera.lookAt(0, 0, 0);
    sun.position.copy(SUN_DIR).multiplyScalar(150); sun.target.position.set(0, 0, 0);
    return;
  }
  let px, py, pz, fx, fz, dist, height, lookY, look;
  if (hero.active) {
    if (Math.abs(hero.speed) > 0.5 || joy.active) camYaw += wrapAngle(hero.yaw - camYaw) * Math.min(1, dt * 2.5);
    px = hero.x; py = hero.y; pz = hero.z; fx = Math.sin(camYaw); fz = Math.cos(camYaw);
    dist = 6.5; height = 3.2; lookY = 1.4; look = 1.5;
  } else {
    const b = player.body, f = forwardOf(b);
    px = b.position.x; py = 0; pz = b.position.z; fx = f.x; fz = f.z;
    dist = player.kind === 'fire' ? 17 : 13; height = player.kind === 'fire' ? 8.5 : 6.5; lookY = 1.5;
    look = 4 + Math.max(0, player.speed) * 0.15;
  }
  _desired.set(px - fx * dist, py + height, pz - fz * dist);
  // não deixar a câmara entrar dentro dos prédios: aproxima-a
  for (let k = 1; k <= 12; k++) {
    const u = k / 12, qx = px - fx * dist * u, qz = pz - fz * dist * u, qy = py + 1.5 + (height - 1.5) * u;
    if (insideBuilding(qx, qz, qy, 0.8)) {
      const u2 = Math.max(0.25, (k - 1) / 12);
      _desired.set(px - fx * dist * u2, py + Math.max(height * 0.8, 1.5 + (height - 1.5) * u2 + 2), pz - fz * dist * u2);
      break;
    }
  }
  camera.position.lerp(_desired, Math.min(1, dt * (hero.active ? 6 : 4)));
  camera.lookAt(px + fx * look, py + lookY, pz + fz * look);
  sun.position.set(px + SUN_DIR.x * 150, SUN_DIR.y * 150, pz + SUN_DIR.z * 150); sun.target.position.set(px, 0, pz);
}

// ============================================================
// Minimapa
// ============================================================
const MINI_SC = 200 / (2 * (HALF + 12)), mp = (v) => (v + HALF + 12) * MINI_SC;
const miniBg = document.createElement('canvas'); miniBg.width = miniBg.height = 200;
{
  const g = miniBg.getContext('2d');
  g.fillStyle = '#6ab04c'; g.fillRect(0, 0, 200, 200);
  g.fillStyle = '#8fd17a'; for (const p of parks) { g.beginPath(); g.arc(mp(p.x), mp(p.z), p.r * MINI_SC, 0, 7); g.fill(); }
  for (const b of buildings) {
    g.fillStyle = b.station === 'police' ? '#1e88e5' : b.station === 'fire' ? '#e53935' : '#d8d0c0';
    g.save(); g.translate(mp(b.x), mp(b.z)); g.rotate(-b.rot); g.fillRect(-b.hw * MINI_SC, -b.hd * MINI_SC, b.hw * 2 * MINI_SC, b.hd * 2 * MINI_SC); g.restore();
  }
  g.strokeStyle = '#555'; g.lineWidth = R * MINI_SC; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const e of edges) { g.beginPath(); e.pts.forEach((p, i) => (i ? g.lineTo(mp(p.x), mp(p.z)) : g.moveTo(mp(p.x), mp(p.z)))); g.stroke(); }
  g.fillStyle = '#555'; g.beginPath(); g.arc(mp(roundNode.x), mp(roundNode.z), RING_OUT * MINI_SC, 0, 7); g.fill();
  g.fillStyle = '#8fd17a'; g.beginPath(); g.arc(mp(roundNode.x), mp(roundNode.z), RING_IN * MINI_SC, 0, 7); g.fill();
}
const miniCtx = ui.mini.getContext('2d');
function drawMinimap(t) {
  const g = miniCtx;
  g.drawImage(miniBg, 0, 0);
  for (const v of vehicles) { if (v === player || v === robber) continue; g.fillStyle = '#eeeeee'; g.fillRect(mp(v.body.position.x) - 1.5, mp(v.body.position.z) - 1.5, 3, 3); }
  g.fillStyle = '#ffcc00'; for (const c of coins) if (!c.taken) g.fillRect(mp(c.x) - 1, mp(c.z) - 1, 2, 2);
  const blink = Math.floor(t * 4) % 2 === 0;
  if (robber) { g.fillStyle = blink ? '#000' : '#ffd600'; g.beginPath(); g.arc(mp(robber.body.position.x), mp(robber.body.position.z), 6, 0, 7); g.fill(); }
  for (const f of fires) for (const p of f.points) if (p.hp > 0) { firePointPos(p); g.fillStyle = blink ? '#ff3d00' : '#ffd600'; g.beginPath(); g.arc(mp(p.x), mp(p.z), 6, 0, 7); g.fill(); break; }
  if (player) {
    const col = player.kind === 'fire' ? '#ff1744' : '#2979ff';
    if (hero.active) {
      g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
      g.fillRect(mp(player.body.position.x) - 4, mp(player.body.position.z) - 4, 8, 8); g.strokeRect(mp(player.body.position.x) - 4, mp(player.body.position.z) - 4, 8, 8);
    }
    const x = hero.active ? hero.x : player.body.position.x, z = hero.active ? hero.z : player.body.position.z, a = hero.active ? hero.yaw : yawOf(player.body);
    g.save(); g.translate(mp(x), mp(z)); g.rotate(-a + Math.PI);
    g.fillStyle = hero.active ? '#ffffff' : col; g.strokeStyle = hero.active ? col : '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}

// ============================================================
// Ciclo principal
// ============================================================
let last = performance.now(), time = 0, miniT = 0, doorT = 0;
const dbg = { freeCam: false };
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  for (const tm of timers) tm.t -= dt;
  const due = timers.filter(tm => tm.t <= 0); timers = timers.filter(tm => tm.t > 0); due.forEach(tm => tm.fn());
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) ui.banner.classList.add('hidden'); }
  crashCD -= dt;

  updateLights(time);
  if (player) controlPlayer(dt);
  for (const v of vehicles) if (v.ai) aiThink(v, dt, time);
  world.step(1 / 60, dt, 4);
  for (const v of vehicles) {
    const hit = collideStatic(v);
    if (v === player && hit > 0.8 && crashCD <= 0) { crashCD = 0.3; hit > 2.5 ? sfx.crash(hit) : sfx.bonk(); }
    syncMesh(v);
    // carros que ficaram presos ou caíram voltam ao trânsito
    if (v.ai && v.kind === 'car') {
      if (Math.abs(v.speed) < 0.3 && v.stunned <= 0) v.stuck = (v.stuck || 0) + dt; else v.stuck = 0;
      const fp = focusPos();
      if (v.stuck > 25 && (!fp || hyp(v.body.position.x - fp.x, v.body.position.z - fp.z) > 60)) {
        removeVehicle(v); spawnAICar(); break;
      }
    }
  }
  syncProps();
  updateHero(dt);
  updatePeds(dt, time);
  updateCoins(dt, time);

  // luzes a piscar
  for (const v of [player, robber]) {
    if (!v || !v.mesh.userData.lights) continue;
    const on = Math.floor(time * 6) % 2 === 0;
    v.mesh.userData.lights[0].material.color.set(on ? '#2979ff' : '#0d2a66');
    v.mesh.userData.lights[1].material.color.set(on ? '#4a0a14' : '#ff1744');
  }

  if (mode === 'police' && robber && !robber.caught) {
    const fp = focusPos();
    const d = hyp(robber.body.position.x - fp.x, robber.body.position.z - fp.z);
    // também apanha se ficar mesmo encostado ao ladrão durante um bocadinho (de carro ou a pé)
    if (d < (hero.active ? 4 : 7)) { catchT += dt * (hero.active ? 2 : 1); if (catchT > 1.5) catchRobber(); } else catchT = Math.max(0, catchT - dt);
  }
  heroSpray = Math.max(0, heroSpray - dt);
  if (mode === 'fire') {
    updateFires(dt);
    const nf = nearestFirePoint();
    const autoSpray = nf && (hero.active ? nf.d < 20 && Math.abs(hero.speed) < 1 : nf.d < 26 && Math.abs(player.speed) < 4);
    if (keys.has('action') || autoSpray) { spray(dt); if (hero.active) heroSpray = 0.2; }
  }
  firePS.update(dt, 1.5, -0.4);
  smokePS.update(dt, 0.8, 2.2);
  waterPS.update(dt, -18, 0.6, (i) => waterHit(i));

  // seta para o objetivo
  let target = null;
  if (robber && !robber.caught) target = robber.body.position;
  else if (mode === 'fire') { const nf = nearestFirePoint(); if (nf) target = nf.p; }
  updateGuide(target);
  // botão de entrar no carro só aparece quando estamos perto
  if (mode !== 'menu' && (doorT -= dt) <= 0) { doorT = 0.2; ui.door.classList.toggle('hidden', hero.active && !nearCar()); }

  if (mode !== 'menu' && (miniT -= dt) <= 0) { miniT = 0.1; drawMinimap(time); }
  if (!dbg.freeCam) updateCamera(dt);
  sky.position.copy(camera.position);
  skyMat.uniforms.uTime.value = time;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ============================================================
// Controlos: teclado, botões de toque
// ============================================================
const KEYMAP = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right',
  W: 'up', S: 'down', A: 'left', D: 'right', ' ': 'space', f: 'action', F: 'action', e: 'door', E: 'door', Enter: 'door' };
addEventListener('keydown', (e) => {
  audio();
  if (e.key === 'Escape') { if (mode !== 'menu') goMenu(); return; }
  const k = KEYMAP[e.key]; if (!k) return;
  e.preventDefault();
  if (mode === 'menu' || e.repeat && (k === 'door' || k === 'space')) return;
  if (k === 'door') { toggleDoor(); return; }
  if (k === 'space') { if (hero.active) heroJump(); else { if (!keys.has('action')) doAction(); keys.add('action'); } return; }
  if (k === 'action' && !keys.has('action')) doAction();
  keys.add(k);
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.key]; if (k) keys.delete(k === 'space' ? 'action' : k); });
addEventListener('blur', () => keys.clear());
function doAction() {
  if (mode === 'police' && (time - sirenT > 2)) {
    sirenT = time;
    if (hero.active) {
      // apito: os peões perto param e acenam
      tone(2600, 0.12, 'sine', 0.08); tone(2600, 0.35, 'sine', 0.08, 0.16, 2400);
      for (const p of peds) if (hyp(p.x - hero.x, p.z - hero.z) < 12 && !(p.cross && p.cross.road)) { p.pause = 2; p.wave = 2; p.jump = 0.5; }
    } else sfx.siren();
  }
}
document.querySelectorAll('.ctl button[data-key]').forEach((btn) => {
  const k = btn.dataset.key;
  const down = (e) => { e.preventDefault(); audio(); btn.classList.add('on'); if (k === 'jump') { heroJump(); return; } if (k === 'action') doAction(); keys.add(k); btn.setPointerCapture?.(e.pointerId); };
  const up = () => { btn.classList.remove('on'); keys.delete(k); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
});
ui.door.addEventListener('pointerdown', (e) => { e.preventDefault(); audio(); toggleDoor(); });
document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { audio(); sfx.tap(); start(b.dataset.mode); }));
$('btnHome').addEventListener('click', goMenu);
$('btnSound').addEventListener('click', () => {
  soundOn = !soundOn; $('btnSound').textContent = soundOn ? '🔊' : '🔇';
  if (!soundOn && 'speechSynthesis' in window) speechSynthesis.cancel();
});
document.addEventListener('contextmenu', (e) => e.preventDefault());

// usado só nos testes automáticos
window.__cidade3d = { renderer, scene, camera, get player() { return player; }, get robber() { return robber; }, get fires() { return fires; }, keys, vehicles, peds, hero, joy,
  get mode() { return mode; }, dbg, nodes, edges, buildings, coins, toggleDoor, heroJump, start, collideStatic, circlePush, insideBuilding };

updateStars();
$('loading').classList.add('hidden');
ui.menu.classList.remove('hidden');
requestAnimationFrame(frame);
