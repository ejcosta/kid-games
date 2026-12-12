// Cidade 3D — polícia e bombeiros. Feito para o João.
// three.js para o 3D, cannon-es para a física. Sem pedidos à rede, sem publicidade.
import * as THREE from './lib/three.min.js';
import * as CANNON from './lib/cannon.min.js';
import { mergeGeometries } from './lib/three-addons.min.js';

// ============================================================
// Configuração
// ============================================================
const N = 6;              // quarteirões por lado
const S = 52;             // distância entre estradas
const R = 12;             // largura da estrada
const HALF = (N * S) / 2; // 156
const LANE = 3;           // distância do centro da estrada ao centro da faixa
const STOP_D = 13;        // onde os carros param antes do cruzamento
const SIDE = 18.4;        // passeio (distância ao centro do quarteirão)
const GROUND = 420;
const roadPos = (k) => k * S - HALF;
const blockCenter = (i) => roadPos(i) + S / 2;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LOW = isTouch; // tablets: sombras e texturas mais leves, menos peões

// Números aleatórios com semente (a cidade é sempre igual)
let seed = 20261212;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// ============================================================
// Gravar estrelas
// ============================================================
const SAVE_KEY = 'cidade-3d-v1';
let save = { stars: 0 };
try { save = Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* */ }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* */ } };

// ============================================================
// HTML
// ============================================================
const $ = (id) => document.getElementById(id);
const ui = { menu: $('menu'), hud: $('hud'), banner: $('banner'), left: $('ctlLeft'), right: $('ctlRight'),
  help: $('keysHelp'), action: $('btnAction'), mini: $('minimap') };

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
function updateStars() { $('menuStars').textContent = save.stars; $('hudStars').textContent = '⭐ ' + save.stars; }

// ============================================================
// Three.js
// ============================================================
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LOW ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#c9dcea');
scene.fog = new THREE.Fog(HORIZON, 150, 380);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 600);
camera.position.set(0, 120, 160); camera.lookAt(0, 0, 0);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// Céu com gradiente e sol; também serve de "ambiente" para os reflexos (vidros e carros)
const SUN_DIR = new THREE.Vector3(0.5, 0.62, 0.32).normalize();
function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSun: { value: SUN_DIR } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 zen = vec3(0.06, 0.20, 0.55), hor = vec3(0.62, 0.74, 0.86), gnd = vec3(0.22, 0.26, 0.22);
        vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.5)) : mix(hor, gnd, clamp(-h * 3.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 800.0) * 30.0 + pow(s, 8.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), makeSkyMaterial());
sky.frustumCulled = false; sky.renderOrder = -1;
scene.add(sky);
{
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), makeSkyMaterial()));
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.9;
  pm.dispose();
}

scene.add(new THREE.HemisphereLight('#dfeaff', '#55603f', 0.55));
const sun = new THREE.DirectionalLight('#fff0d8', 3.2);
sun.position.copy(SUN_DIR).multiplyScalar(150);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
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
world.addContactMaterial(new CANNON.ContactMaterial(matCar, matGround, { friction: 0.0, restitution: 0.0 }));
const groundBody = new CANNON.Body({ mass: 0, material: matGround, shape: new CANNON.Plane() });
groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(groundBody);
function staticBox(x, y, z, hx, hy, hz, mat = matGround) {
  const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)) });
  b.position.set(x, y, z); world.addBody(b); return b;
}
// muros invisíveis à volta da cidade
const WALL = HALF + 14;
staticBox(WALL, 5, 0, 1, 5, WALL); staticBox(-WALL, 5, 0, 1, 5, WALL);
staticBox(0, 5, WALL, WALL, 5, 1); staticBox(0, 5, -WALL, WALL, 5, 1);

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

// Chão: estradas, passeios, passadeiras, linhas — tudo numa só textura
const GT = LOW ? 2048 : 4096;
const g2t = (v) => ((v + GROUND / 2) / GROUND) * GT;
const blockKind = []; // [i][j] -> 'build' | 'park' | 'police' | 'fire'
for (let i = 0; i < N; i++) { blockKind[i] = []; for (let j = 0; j < N; j++) blockKind[i][j] = rnd() < 0.18 ? 'park' : 'build'; }
blockKind[1][3] = 'police'; blockKind[4][2] = 'fire'; blockKind[2][2] = 'park';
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
const groundTex = canvasTex(GT, GT, (g) => {
  const m = GT / GROUND; // px por metro
  const ext = HALF + R / 2;
  g.fillStyle = noisePattern(g, '#5e8f3e', 0.18, 128, 2); g.fillRect(0, 0, GT, GT);
  // asfalto
  const asphalt = noisePattern(g, '#3b3e43', 0.22, 128, 1);
  for (let k = 0; k <= N; k++) {
    g.fillStyle = asphalt;
    g.fillRect(g2t(roadPos(k) - R / 2), g2t(-ext), R * m, 2 * ext * m);
    g.fillRect(g2t(-ext), g2t(roadPos(k) - R / 2), 2 * ext * m, R * m);
    // marcas de pneus (mais escuras) no meio das faixas
    g.fillStyle = 'rgba(0,0,0,0.10)';
    for (const o of [-LANE - 0.8, -LANE + 0.8, LANE - 0.8, LANE + 0.8]) {
      g.fillRect(g2t(roadPos(k) + o - 0.35), g2t(-ext), 0.7 * m, 2 * ext * m);
      g.fillRect(g2t(-ext), g2t(roadPos(k) + o - 0.35), 2 * ext * m, 0.7 * m);
    }
  }
  // remendos no asfalto
  for (let i = 0; i < 90; i++) {
    const k = Math.floor(rnd() * (N + 1)), t = (rnd() * 2 - 1) * HALF, w = 1 + rnd() * 3, h = 1 + rnd() * 2;
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.04)';
    if (rnd() < 0.5) g.fillRect(g2t(roadPos(k) + (rnd() * 2 - 1) * 4), g2t(t), w * m, h * m);
    else g.fillRect(g2t(t), g2t(roadPos(k) + (rnd() * 2 - 1) * 4), w * m, h * m);
  }
  const sidewalk = noisePattern(g, '#c4c0b6', 0.12, 128, 1);
  const plaza = noisePattern(g, '#a9a397', 0.12, 128, 1);
  const grass = noisePattern(g, '#5f9a40', 0.22, 128, 2);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = blockCenter(i), cz = blockCenter(j), kind = blockKind[i][j];
    // lancil (borda do passeio) com sombra para a estrada
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(g2t(cx - 20.25), g2t(cz - 20.25), 40.5 * m, 40.5 * m);
    g.fillStyle = '#d9d6cf'; g.fillRect(g2t(cx - 20), g2t(cz - 20), 40 * m, 40 * m);
    g.fillStyle = sidewalk; g.fillRect(g2t(cx - 19.7), g2t(cz - 19.7), 39.4 * m, 39.4 * m);
    // juntas das lajes do passeio
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = Math.max(1, 0.05 * m);
    g.beginPath();
    for (let q = -19.7; q <= 19.7; q += 1.5) {
      g.moveTo(g2t(cx + q), g2t(cz - 19.7)); g.lineTo(g2t(cx + q), g2t(cz + 19.7));
      g.moveTo(g2t(cx - 19.7), g2t(cz + q)); g.lineTo(g2t(cx + 19.7), g2t(cz + q));
    }
    g.stroke();
    g.fillStyle = kind === 'park' ? grass : plaza;
    g.fillRect(g2t(cx - 17), g2t(cz - 17), 34 * m, 34 * m);
    if (kind === 'park') {
      g.fillStyle = noisePattern(g, '#d8c79c', 0.15, 64, 1);
      g.fillRect(g2t(cx - 1.5), g2t(cz - 17), 3 * m, 34 * m); g.fillRect(g2t(cx - 17), g2t(cz - 1.5), 34 * m, 3 * m);
      g.beginPath(); g.arc(g2t(cx), g2t(cz), 5 * m, 0, 7); g.fill();
    }
    // tampas de esgoto
    g.fillStyle = '#2b2d30';
    const mx = cx + 26, mz = cz + (rnd() * 2 - 1) * 15;
    g.beginPath(); g.arc(g2t(mx + 2), g2t(mz), 0.35 * m, 0, 7); g.fill();
  }
  // linhas tracejadas, passadeiras e linhas de paragem
  g.fillStyle = 'rgba(240,240,235,0.9)';
  for (let k = 0; k <= N; k++) for (let l = 0; l < N; l++) {
    const a = roadPos(l) + R / 2 + 4, b = roadPos(l + 1) - R / 2 - 4, r = roadPos(k);
    for (let s = a; s < b - 2; s += 5) {
      g.fillRect(g2t(r - 0.08), g2t(s), 0.16 * m, 2.5 * m);
      g.fillRect(g2t(s), g2t(r - 0.08), 2.5 * m, 0.16 * m);
    }
    // linhas brancas contínuas nas bermas
    for (const o of [-R / 2 + 0.35, R / 2 - 0.45]) {
      g.fillRect(g2t(r + o), g2t(roadPos(l) + R / 2), 0.1 * m, (S - R) * m);
      g.fillRect(g2t(roadPos(l) + R / 2), g2t(r + o), (S - R) * m, 0.1 * m);
    }
  }
  for (let k = 0; k <= N; k++) for (let l = 0; l <= N; l++) {
    const x = roadPos(k), z = roadPos(l);
    for (const sgn of [-1, 1]) {
      for (let q = -R / 2 + 0.6; q < R / 2 - 0.5; q += 1.2) {
        g.fillRect(g2t(x + q), g2t(z + sgn * (R / 2 + 0.6) - (sgn < 0 ? 3 : 0)), 0.6 * m, 3 * m);
        g.fillRect(g2t(x + sgn * (R / 2 + 0.6) - (sgn < 0 ? 3 : 0)), g2t(z + q), 3 * m, 0.6 * m);
      }
    }
    g.fillRect(g2t(x - R / 2), g2t(z - R / 2 - 4.3), (R / 2) * m, 0.45 * m);
    g.fillRect(g2t(x), g2t(z + R / 2 + 3.85), (R / 2) * m, 0.45 * m);
    g.fillRect(g2t(x + R / 2 + 3.85), g2t(z - R / 2), 0.45 * m, (R / 2) * m);
    g.fillRect(g2t(x - R / 2 - 4.3), g2t(z), 0.45 * m, (R / 2) * m);
  }
});
const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND),
  new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92, metalness: 0 }));
groundMesh.rotation.x = -Math.PI / 2; groundMesh.receiveShadow = true;
scene.add(groundMesh);
const farGrass = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: '#557f3a', roughness: 1 }));
farGrass.rotation.x = -Math.PI / 2; farGrass.position.y = -0.05; scene.add(farGrass);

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

// Peças de geometria guardadas por material; no fim junta-se tudo (poucos draw calls)
const pieces = {};
function piece(key, geo, tint) {
  const c = new THREE.Color(tint || '#ffffff');
  const n = geo.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  (pieces[key] = pieces[key] || []).push(geo);
}
// 4 paredes com UVs em metros (módulos de janela inteiros)
function walls(key, x, y0, z, w, h, d, tint, floorH) {
  const nu = (len) => Math.max(1, Math.round(len / BAY_W)), nv = Math.max(1, Math.round(h / floorH));
  const faces = [[0, d / 2, 0, w], [Math.PI, -d / 2, 0, w], [Math.PI / 2, 0, w / 2, d], [-Math.PI / 2, 0, -w / 2, d]];
  for (const [rot, oz, ox, len] of faces) {
    const p = new THREE.PlaneGeometry(len, h);
    const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nu(len), uv.getY(i) * nv);
    p.rotateY(rot); p.translate(x + ox, y0 + h / 2, z + oz);
    piece(key, p, tint);
  }
}
function boxPiece(key, x, y, z, w, h, d, tint) { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); piece(key, b, tint); }

const buildings = []; // {x,z,w,d,h,sx,sz}
function addBuilding(x, z, w, d, h, style, sx, sz, tintIdx) {
  const tints = TINTS[style]; const tint = tints[(tintIdx ?? Math.floor(rnd() * 99)) % tints.length];
  const shops = style !== 'glass' && h > 9;
  if (shops) {
    walls('shop', x, 0, z, w, SHOP_H, d, '#ffffff', SHOP_H);
    walls(style, x, SHOP_H, z, w, h - SHOP_H, d, tint, FLOOR_H);
    boxPiece('trim', x, SHOP_H, z, w + 0.3, 0.35, d + 0.3, '#e6e1d6'); // cornija
  } else walls(style, x, 0, z, w, h, d, tint, style === 'glass' ? 4 : FLOOR_H);
  // telhado com platibanda e equipamentos
  const roof = new THREE.PlaneGeometry(w, d); roof.rotateX(-Math.PI / 2); roof.translate(x, h, z);
  const ruv = roof.attributes.uv; for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) * w / 4, ruv.getY(i) * d / 4);
  piece('roof', roof, '#ffffff');
  const pt = style === 'glass' ? '#8a97a1' : '#e4e0d8';
  boxPiece('trim', x, h + 0.45, z + d / 2 - 0.15, w, 0.9, 0.3, pt); boxPiece('trim', x, h + 0.45, z - d / 2 + 0.15, w, 0.9, 0.3, pt);
  boxPiece('trim', x + w / 2 - 0.15, h + 0.45, z, 0.3, 0.9, d - 0.6, pt); boxPiece('trim', x - w / 2 + 0.15, h + 0.45, z, 0.3, 0.9, d - 0.6, pt);
  const units = 1 + Math.floor(rnd() * 3);
  for (let u = 0; u < units; u++) {
    const uw = 1.2 + rnd() * 2, ud = 1.2 + rnd() * 2, uh = 0.8 + rnd() * 1.4;
    boxPiece('equip', x + (rnd() - 0.5) * (w - uw - 1.5), h + uh / 2, z + (rnd() - 0.5) * (d - ud - 1.5), uw, uh, ud, '#ffffff');
  }
  if (h > 20 && rnd() < 0.5) { // depósito de água
    const c = new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12); c.translate(x + w * 0.2, h + 2.6, z - d * 0.2); piece('equip', c, '#d0c4b0');
  }
  staticBox(x, h / 2, z, w / 2, h / 2, d / 2);
  const b = { x, z, w, d, h, sx, sz };
  buildings.push(b);
  return b;
}
function finishCity() {
  for (const [key, list] of Object.entries(pieces)) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), MATS[key]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

function labelTex(text, bg, fg = '#fff') {
  return canvasTex(512, 128, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.fillStyle = fg; g.font = 'bold 76px "Trebuchet MS", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 68);
  });
}

// ============================================================
// Construir a cidade
// ============================================================
const tmpColor = new THREE.Color();
// Árvores, candeeiros, caixotes — com InstancedMesh (rápido no tablet)
const treeSpots = [];
const lampSpots = [];
const binSpots = [];
const pickStyle = () => FACADE_STYLES[Math.floor(rnd() * FACADE_STYLES.length)];
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const cx = blockCenter(i), cz = blockCenter(j), kind = blockKind[i][j];
  if (kind === 'build') {
    if (rnd() < 0.22) {
      const st = rnd() < 0.6 ? 'glass' : 'concrete';
      addBuilding(cx, cz, 26 + rnd() * 4, 26 + rnd() * 4, 24 + Math.floor(rnd() * 8) * 4, st, 0, 0);
    } else {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        if (rnd() < 0.12) { treeSpots.push([cx + sx * 8.5, cz + sz * 8.5]); continue; }
        const w = 10 + rnd() * 4, d = 10 + rnd() * 4, h = SHOP_H + (1 + Math.floor(rnd() * 6)) * FLOOR_H;
        addBuilding(cx + sx * 8.5, cz + sz * 8.5, w, d, h, pickStyle(), sx, sz);
      }
    }
  } else if (kind === 'park') {
    for (let t = 0; t < 12; t++) {
      const x = cx + (rnd() * 2 - 1) * 14, z = cz + (rnd() * 2 - 1) * 14;
      if (Math.abs(x - cx) < 3.5 || Math.abs(z - cz) < 3.5 || Math.hypot(x - cx, z - cz) < 7) continue;
      treeSpots.push([x, z]);
    }
  } else {
    const isPolice = kind === 'police';
    const b = addBuilding(cx, cz - 4, 30, 18, 11, isPolice ? 'concrete' : 'brick', 0, 0, isPolice ? 2 : 0);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshStandardMaterial({ map: labelTex(isPolice ? 'POLÍCIA' : 'BOMBEIROS', isPolice ? '#0d47a1' : '#b71c1c'), roughness: 0.5 }));
    sign.position.set(cx, 8.4, cz - 4 + 9.08); scene.add(sign);
    // portões da garagem
    const doorTex = canvasTex(256, 256, (g) => { g.fillStyle = isPolice ? '#d8dde3' : '#c62828'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 3); });
    for (const dx of [-8, 0, 8]) {
      const door = new THREE.Mesh(new THREE.PlaneGeometry(6, 5), new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.6, metalness: 0.3 }));
      door.position.set(cx + dx, 2.5, cz - 4 + 9.06); scene.add(door);
    }
    b.station = isPolice ? 'police' : 'fire';
  }
  // candeeiros no meio de cada lado do quarteirão (virados para a estrada)
  lampSpots.push([cx + 19.4, cz, Math.PI / 2], [cx - 19.4, cz, -Math.PI / 2], [cx, cz + 19.4, 0], [cx, cz - 19.4, Math.PI]);
  // árvores de rua nos passeios
  for (const [tx, tz] of [[cx + 18.9, cz - 10], [cx - 18.9, cz + 10], [cx + 10, cz + 18.9], [cx - 10, cz - 18.9]]) if (rnd() < 0.6) treeSpots.push([tx, tz, 0.75]);
  // um caixote do lixo por quarteirão
  const side = Math.floor(rnd() * 4), off = (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 3);
  const bx = [cx + 19.3, cx - 19.3, cx + off, cx + off][side], bz = [cz + off, cz + off, cz + 19.3, cz - 19.3][side];
  binSpots.push([bx, bz]);
}
finishCity();
// árvores à volta da cidade (sempre fora das estradas)
for (let a = 0; a < 200; a++) {
  const x = (rnd() * 2 - 1) * (HALF + 60), z = (rnd() * 2 - 1) * (HALF + 60);
  if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 16) continue;
  treeSpots.push([x, z]);
}

const dummy = new THREE.Object3D();
function instanced(geo, mat, spots, fn, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, spots.length);
  spots.forEach((s, i) => { dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); fn(dummy, s, i); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
  m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
}
// árvores: copa feita de várias "bolas" com cores diferentes
{
  const parts = [];
  for (const [ox, oy, oz, r] of [[0, 0, 0, 1.9], [1.1, -0.4, 0.4, 1.4], [-1.0, -0.3, -0.5, 1.5], [0.2, 0.9, -0.3, 1.3], [-0.3, -0.2, 1.1, 1.3]]) {
    const g = new THREE.IcosahedronGeometry(r, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(p.getX(i) * 7.1 + p.getY(i) * 3.3) * 0.12); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    g.translate(ox, oy, oz);
    const n = p.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = 0.75 + Math.random() * 0.35; col[i * 3] = 0.85 * v; col[i * 3 + 1] = v; col[i * 3 + 2] = 0.7 * v; }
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
treeSpots.forEach(([x, z]) => { if (Math.abs(x) < HALF + 10 && Math.abs(z) < HALF + 10) staticBox(x, 1.5, z, 0.3, 1.5, 0.3); });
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
lampSpots.forEach(([x, z]) => staticBox(x, 3, z, 0.15, 3, 0.15));

// ---------- Semáforos e STOP ----------
const lightNodes = [], stopNodes = [];
for (let k = 0; k <= N; k++) for (let l = 0; l <= N; l++) {
  const interior = k > 0 && k < N && l > 0 && l < N;
  (interior ? lightNodes : stopNodes).push([k, l]);
}
// Cada cruzamento: um poste em cada canto, com luzes viradas para quem chega.
// Os semáforos de todos os cruzamentos estão sincronizados (eixo X verde / eixo Z verde).
const poleSpots = [], headX = [], headZ = [];
for (const [k, l] of lightNodes) {
  const x = roadPos(k), z = roadPos(l), o = R / 2 + 1.2;
  // quem anda em +x vê o semáforo no canto (+o, +o) virado para -x; etc.
  poleSpots.push([x + o, z + o], [x - o, z - o], [x + o, z - o], [x - o, z + o]);
  headX.push([x + o, z + o, -1], [x - o, z - o, 1]);  // virados para o trânsito do eixo X
  headZ.push([x + o, z - o, -1], [x - o, z + o, 1]);  // virados para o trânsito do eixo Z
}
instanced(new THREE.CylinderGeometry(0.12, 0.12, 4.6, 6), new THREE.MeshStandardMaterial({ color: '#37474f' }), poleSpots,
  (o, [x, z]) => { o.position.set(x, 2.3, z); });
poleSpots.forEach(([x, z]) => staticBox(x, 2.3, z, 0.15, 2.3, 0.15));
const housingMat = new THREE.MeshStandardMaterial({ color: '#212121' });
instanced(new THREE.BoxGeometry(0.5, 1.6, 0.5), housingMat, [...headX, ...headZ], (o, [x, z]) => { o.position.set(x, 5.2, z); });
const LIGHT_ON = { r: new THREE.Color('#ff1744'), y: new THREE.Color('#ffd600'), g: new THREE.Color('#00e676') };
const LIGHT_OFF = { r: new THREE.Color('#4a1010'), y: new THREE.Color('#4a3d00'), g: new THREE.Color('#0d3b1e') };
const lampMats = { X: {}, Z: {} };
const lampGeo = new THREE.SphereGeometry(0.17, 8, 6);
for (const axis of ['X', 'Z']) {
  const heads = axis === 'X' ? headX : headZ;
  ['r', 'y', 'g'].forEach((c, ci) => {
    const mat = new THREE.MeshBasicMaterial({ color: LIGHT_OFF[c] });
    lampMats[axis][c] = mat;
    const spots = [];
    for (const [x, z, sgn] of heads) spots.push(axis === 'X' ? [x + sgn * 0.27, z, ci] : [x, z + sgn * 0.27, ci]);
    instanced(lampGeo, mat, spots, (o, [x, z, i]) => { o.position.set(x, 5.7 - i * 0.5, z); }).castShadow = false;
  });
}
const LIGHT_CYCLE = 18;
function lightState(axis, t) {
  const p = t % LIGHT_CYCLE;
  if (axis === 'X') return p < 7 ? 'g' : p < 9 ? 'y' : 'r';
  return p < 9 ? 'r' : p < 16 ? 'g' : p < 18 ? 'y' : 'r';
}
function updateLights(t) {
  for (const axis of ['X', 'Z']) {
    const s = lightState(axis, t);
    for (const c of ['r', 'y', 'g']) lampMats[axis][c].color.copy(c === s ? LIGHT_ON[c] : LIGHT_OFF[c]);
  }
}
// Sinais de STOP nos cruzamentos da periferia
const stopTex = canvasTex(128, 128, (g) => {
  g.translate(64, 64); g.fillStyle = '#fff'; g.beginPath();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(Math.cos(a) * 62, Math.sin(a) * 62); } g.fill();
  g.fillStyle = '#d50000'; g.beginPath();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(Math.cos(a) * 56, Math.sin(a) * 56); } g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 0, 2);
});
const stopSigns = [];
for (const [k, l] of stopNodes) {
  const x = roadPos(k), z = roadPos(l), o = R / 2 + 1.2;
  // um sinal para cada direção de chegada que existe
  const arrivals = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dz] of arrivals) {
    const fk = k - dx, fl = l - dz; // de onde vem
    if (fk < 0 || fk > N || fl < 0 || fl > N) continue;
    // o sinal fica à direita de quem chega, antes do cruzamento
    const rx = -dz, rz = dx;
    stopSigns.push([x - dx * o + rx * o, z - dz * o + rz * o, Math.atan2(-dx, -dz)]);
  }
}
instanced(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6), new THREE.MeshStandardMaterial({ color: '#9e9e9e' }), stopSigns,
  (o, [x, z]) => { o.position.set(x, 1.3, z); o.rotation.set(0, 0, 0); });
instanced(new THREE.CircleGeometry(0.6, 8), new THREE.MeshStandardMaterial({ map: stopTex, side: THREE.DoubleSide }), stopSigns,
  (o, [x, z, a]) => { o.position.set(x, 2.8, z); o.rotation.set(0, a, Math.PI / 8); });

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

// ---------- Trânsito (carros controlados pelo computador) ----------
const nodePos = (k, l) => ({ x: roadPos(k), z: roadPos(l) });
const neighbours = (k, l) => [[k + 1, l], [k - 1, l], [k, l + 1], [k, l - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a <= N && b <= N);
function laneWaypoints(from, to) {
  // pontos: saída do cruzamento "from" e linha de paragem antes de "to" (na faixa da direita)
  const A = nodePos(...from), B = nodePos(...to);
  const dx = Math.sign(B.x - A.x), dz = Math.sign(B.z - A.z);
  const rx = -dz, rz = dx; // direita
  return [
    { x: A.x + dx * (R / 2 + 1) + rx * LANE, z: A.z + dz * (R / 2 + 1) + rz * LANE, type: 'exit' },
    { x: B.x - dx * STOP_D + rx * LANE, z: B.z - dz * STOP_D + rz * LANE, type: 'stop', node: to, axis: dx !== 0 ? 'X' : 'Z' },
  ];
}
function chooseNext(v, node, avoid) {
  let opts = neighbours(...node).filter(n => !(avoid && n[0] === avoid[0] && n[1] === avoid[1]));
  if (!opts.length) opts = neighbours(...node);
  if (v.kind === 'robber' && player) {
    // o ladrão foge para longe da polícia (com um bocadinho de sorte)
    let best = opts[0], bs = -Infinity;
    for (const n of opts) {
      const p = nodePos(...n);
      const s = Math.hypot(p.x - player.body.position.x, p.z - player.body.position.z) + Math.random() * 60;
      if (s > bs) { bs = s; best = n; }
    }
    return best;
  }
  return pick(opts);
}
const COLORS = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#f06292', '#8d6e63', '#ffffff'];
function spawnAICar(kind = 'car', node = null) {
  const k0 = node ? node[0] : Math.floor(Math.random() * (N + 1)), l0 = node ? node[1] : Math.floor(Math.random() * (N + 1));
  let from = [k0, l0], to = pick(neighbours(...from)), wps = laneWaypoints(from, to), p = wps[0];
  // não nascer em cima de outro carro
  for (let tries = 0; tries < 20 && vehicles.some(o => Math.hypot(o.body.position.x - p.x, o.body.position.z - p.z) < 9); tries++) {
    from = [Math.floor(Math.random() * (N + 1)), Math.floor(Math.random() * (N + 1))];
    to = pick(neighbours(...from)); wps = laneWaypoints(from, to); p = wps[0];
  }
  const B = nodePos(...to), A = nodePos(...from);
  const yaw = Math.atan2(Math.sign(B.x - A.x), Math.sign(B.z - A.z));
  const v = makeVehicle(kind, p.x, p.z, yaw, pick(COLORS));
  v.ai = true; v.from = from; v.to = to; v.wp = [wps[1]]; v.cruise = kind === 'robber' ? 15 : 8 + Math.random() * 3;
  return v;
}
function aiThink(v, dt, t) {
  const b = v.body;
  if (v.stunned > 0) { v.stunned -= dt; b.angularVelocity.x = b.angularVelocity.z = 0; return; }
  if (v.caught) { driveBody(v, 0, 0, 20, dt, 6); return; }
  let wp = v.wp[0];
  if (!wp) { v.wp = laneWaypoints(v.from, v.to).slice(1); wp = v.wp[0]; }
  const dx = wp.x - b.position.x, dz = wp.z - b.position.z, dist = Math.hypot(dx, dz);
  let target = v.cruise;
  const yaw = yawOf(b), diff = wrapAngle(Math.atan2(dx, dz) - yaw);
  if (wp.type === 'stop' && v.kind !== 'robber') {
    // abrandar antes da linha de paragem e respeitar semáforo/STOP
    const interior = wp.node[0] > 0 && wp.node[0] < N && wp.node[1] > 0 && wp.node[1] < N;
    let mustStop = false;
    if (interior) mustStop = lightState(wp.axis, t) !== 'g' && !(lightState(wp.axis, t) === 'y' && dist < 3);
    else mustStop = v.wait < 1.0; // STOP: parar 1 segundo
    if (mustStop && dist < 14) target = Math.min(target, Math.max(0, (dist - 0.8) * 1.1));
    if (mustStop && dist < 1.2) { target = 0; if (!interior && Math.abs(v.speed) < 0.6) v.wait += dt; }
  }
  // não bater no carro da frente (o ladrão não se importa)
  if (v.kind !== 'robber') {
    const f = forwardOf(b);
    for (const o of vehicles) {
      if (o === v) continue;
      const ox = o.body.position.x - b.position.x, oz = o.body.position.z - b.position.z;
      const ahead = ox * f.x + oz * f.z, side = Math.abs(ox * f.z - oz * f.x);
      if (ahead > 0 && ahead < 11 && side < 2.6) target = Math.min(target, Math.max(0, (ahead - 6) * 1.2));
    }
    // nem nos peões que estão na estrada
    for (const p of peds) {
      if (!p.crossing) continue;
      const ox = p.x - b.position.x, oz = p.z - b.position.z;
      const ahead = ox * f.x + oz * f.z, side = Math.abs(ox * f.z - oz * f.x);
      if (ahead > 0 && ahead < 10 && side < 3) target = 0;
    }
  }
  if (Math.abs(diff) > 0.5) target = Math.min(target, v.kind === 'robber' ? 9 : 5);
  driveBody(v, target, clamp(diff * 3, -2.2, 2.2), v.kind === 'robber' ? 9 : 5, dt, 8);
  const reach = wp.type === 'stop' ? 1.2 : 3;
  if (dist < reach && (wp.type !== 'stop' || target > 0.5 || v.kind === 'robber' || dist < 0.5 && !(v.wait < 1.0 && false))) {
    if (wp.type === 'stop') {
      // pode avançar? (para semáforo só passa se não precisar de parar)
      const interior = wp.node[0] > 0 && wp.node[0] < N && wp.node[1] > 0 && wp.node[1] < N;
      const ok = v.kind === 'robber' || (interior ? lightState(wp.axis, t) === 'g' || lightState(wp.axis, t) === 'y' : v.wait >= 1.0);
      if (!ok) return;
      v.wait = 0;
      const next = chooseNext(v, v.to, v.from);
      v.from = v.to; v.to = next;
      v.wp = laneWaypoints(v.from, v.to);
    } else v.wp.shift();
  }
}

// ============================================================
// Peões (bonecos estilo Lego)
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
for (let i = 0; i < PED_N; i++) {
  const bi = Math.floor(Math.random() * N), bj = Math.floor(Math.random() * N);
  const p = { bi, bj, s: Math.random() * 4, dir: Math.random() < 0.5 ? 1 : -1, speed: 1.1 + Math.random() * 0.6,
    off: 0, jump: 0, phase: Math.random() * 6, x: 0, z: 0, yaw: 0, crossing: null, h: 0.92 + Math.random() * 0.14 };
  peds.push(p);
  const shirt = pick(SHIRTS), skin = pick(SKIN), pants = pick(PANTS);
  pedTorso.setColorAt(i, tmpC.set(shirt));
  pedHead.setColorAt(i, tmpC.set(skin));
  pedHair.setColorAt(i, tmpC.set(pick(HAIR)));
  pedLegs.setColorAt(i * 2, tmpC.set(pants)); pedLegs.setColorAt(i * 2 + 1, tmpC.set(pants));
  pedArms.setColorAt(i * 2, tmpC.set(shirt)); pedArms.setColorAt(i * 2 + 1, tmpC.set(shirt));
}
// perímetro do passeio: s em [0,4): 0..1 lado norte, 1..2 este, 2..3 sul, 3..4 oeste
function sidewalkPoint(p, inset) {
  const cx = blockCenter(p.bi), cz = blockCenter(p.bj), r = SIDE - inset;
  const s = ((p.s % 4) + 4) % 4, side = Math.floor(s), u = s - side;
  if (side === 0) return [cx - r + u * 2 * r, cz - r];
  if (side === 1) return [cx + r, cz - r + u * 2 * r];
  if (side === 2) return [cx + r - u * 2 * r, cz + r];
  return [cx - r, cz + r - u * 2 * r];
}
function updatePeds(dt, t) {
  const pp = player ? player.body.position : null;
  for (let i = 0; i < PED_N; i++) {
    const p = peds[i];
    let nx, nz;
    if (p.crossing) {
      // atravessar a passadeira para o quarteirão vizinho
      const c = p.crossing; c.u += (p.speed * dt) / c.len;
      nx = c.ax + (c.bx - c.ax) * c.u; nz = c.az + (c.bz - c.az) * c.u;
      if (c.u >= 1) { p.bi = c.bi; p.bj = c.bj; p.s = c.s; p.crossing = null; }
    } else {
      const ps = p.s;
      p.s += (p.dir * p.speed * dt) / (2 * SIDE);
      // ao passar num canto, às vezes atravessa a rua (só com o semáforo dos peões verde)
      if (Math.floor(ps) !== Math.floor(p.s) && Math.random() < 0.35) tryCross(p, t);
      // fugir de carros que vêm para o passeio
      let danger = false;
      if (pp) { const [x0, z0] = sidewalkPoint(p, 0); if (Math.hypot(pp.x - x0, pp.z - z0) < 7) danger = true; }
      p.off += ((danger ? 2.8 : 0) - p.off) * Math.min(1, dt * 6);
      if (danger && p.jump <= 0) p.jump = 0.5;
      [nx, nz] = sidewalkPoint(p, p.off);
    }
    if (p.jump > 0) p.jump -= dt;
    const dx = nx - p.x, dz = nz - p.z;
    if (Math.abs(dx) + Math.abs(dz) > 1e-4) p.yaw = Math.atan2(dx, dz);
    p.x = nx; p.z = nz; p.phase += dt * p.speed * 6;
    const hop = p.jump > 0 ? Math.sin((p.jump / 0.5) * Math.PI) * 0.7 : 0;
    const swing = Math.sin(p.phase) * 0.55, bob = Math.abs(Math.cos(p.phase)) * 0.04;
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
      dummy.rotation.set((k ? -swing : swing) * 0.8, p.yaw, 0, 'YXZ'); dummy.updateMatrix(); pedArms.setMatrixAt(i * 2 + k, dummy.matrix);
    }
    dummy.scale.set(1, 1, 1);
  }
  pedTorso.instanceMatrix.needsUpdate = pedHead.instanceMatrix.needsUpdate = pedHair.instanceMatrix.needsUpdate = pedLegs.instanceMatrix.needsUpdate = pedArms.instanceMatrix.needsUpdate = true;
}
function tryCross(p, t) {
  // canto em que está
  const s = Math.round(((p.s % 4) + 4) % 4) % 4; // 0=NO,1=NE,2=SE,3=SO
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const [sx, sz] = corners[s];
  // atravessar na direção X ou Z
  const alongX = Math.random() < 0.5;
  const nbi = p.bi + (alongX ? sx : 0), nbj = p.bj + (alongX ? 0 : sz);
  if (nbi < 0 || nbj < 0 || nbi >= N || nbj >= N) return;
  // peões atravessam quando os carros do eixo perpendicular estão parados
  const carsAxis = alongX ? 'Z' : 'X';
  if (lightState(carsAxis, t) !== 'r' || (LIGHT_CYCLE - (t % LIGHT_CYCLE)) % 9 < 4) return;
  const cx = blockCenter(p.bi), cz = blockCenter(p.bj);
  const ax = cx + sx * (SIDE - 1.6), az = cz + sz * (SIDE - 1.6);
  const bx = alongX ? ax + sx * (S - 2 * SIDE + 3.2) : ax, bz = alongX ? az : az + sz * (S - 2 * SIDE + 3.2);
  // o canto oposto no quarteirão novo tem s diferente
  const ns = alongX ? (sx > 0 ? (sz > 0 ? 3 : 0) : (sz > 0 ? 2 : 1)) : (sz > 0 ? (sx > 0 ? 1 : 0) : (sx > 0 ? 2 : 3));
  p.crossing = { ax, az, bx, bz, u: 0, len: Math.hypot(bx - ax, bz - az), bi: nbi, bj: nbj, s: ns };
}

// ============================================================
// Caixotes do lixo e cones (empurráveis, com física)
// ============================================================
const props = [];
const binGeo = new THREE.CylinderGeometry(0.55, 0.45, 1.3, 10);
const binMat = new THREE.MeshStandardMaterial({ color: '#2e7d32' });
const binLidMat = new THREE.MeshStandardMaterial({ color: '#1b5e20' });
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
const coneGeo = new THREE.ConeGeometry(0.35, 0.9, 10);
const coneMat = new THREE.MeshStandardMaterial({ color: '#ff6d00' });
for (let i = 0; i < 18; i++) {
  const k = 1 + Math.floor(rnd() * (N - 1)), l = Math.floor(rnd() * N);
  const along = rnd() < 0.5;
  const x = along ? roadPos(k) - 5 : roadPos(l) + 10 + rnd() * 30, z = along ? roadPos(l) + 10 + rnd() * 30 : roadPos(k) - 5;
  const m = new THREE.Mesh(coneGeo, coneMat); m.castShadow = !LOW; scene.add(m);
  const b = new CANNON.Body({ mass: 3, material: matProp, shape: new CANNON.Box(new CANNON.Vec3(0.3, 0.45, 0.3)), linearDamping: 0.3, angularDamping: 0.3 });
  b.position.set(x, 0.46, z); b.allowSleep = true; b.sleep(); world.addBody(b);
  props.push({ kind: 'cone', body: b, mesh: m });
}
function syncProps() {
  for (const p of props) {
    if (p.body.sleepState === CANNON.Body.SLEEPING && p.synced) continue;
    p.mesh.position.copy(p.body.position); p.mesh.quaternion.copy(p.body.quaternion); p.synced = true;
    if (p.body.position.y < -5) { p.body.position.set(p.home ? p.home[0] : 0, 1, p.home ? p.home[1] : 0); p.body.velocity.setZero(); }
  }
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
// Estado do jogo
// ============================================================
let mode = 'menu';
let player = null, robber = null;
let fires = [];      // {points:[{x,y,z,hp,r, prop?}], kind, label}
let timers = [];
const after = (s, fn) => timers.push({ t: s, fn });
const keys = new Set();
let sirenT = 0, catchT = 0, robberHits = 0, sprayOn = false;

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
// Marcador do ladrão / do fogo (anel no chão)
const ring = new THREE.Mesh(new THREE.RingGeometry(3, 3.6, 32), new THREE.MeshBasicMaterial({ color: '#ffd400', transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false; scene.add(ring);
const guideEl = $('guide'), guideArrow = $('guideArrow'), guideDist = $('guideDist');
const _camDir = new THREE.Vector3();
function updateGuide(target) {
  if (!player || !target) { guideEl.classList.add('hidden'); beacon.visible = false; ring.visible = false; return; }
  const b = player.body.position, dx = target.x - b.x, dz = target.z - b.z, d = Math.hypot(dx, dz);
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
  if (player) removeVehicle(player);
  if (robber) removeVehicle(robber);
  player = null; robber = null; fires = []; timers = []; updateGuide(null);
  fireLight.intensity = 0; sprayOn = false;
}
function start(m) {
  clearMission();
  mode = m;
  ui.menu.classList.add('hidden'); ui.hud.classList.remove('hidden');
  ui.left.classList.remove('hidden'); ui.right.classList.remove('hidden');
  if (!isTouch) ui.help.classList.remove('hidden');
  ui.action.textContent = m === 'fire' ? '💧' : '📢';
  if (m === 'police') {
    const st = buildings.find(b => b.station === 'police');
    player = makeVehicle('police', st.x - 6, st.z + 4 + S / 2 + LANE, Math.PI / 2);
    banner('Há um ladrão em fuga! 🚓', 3);
    sfx.siren();
    after(1.5, spawnRobber);
  } else {
    const st = buildings.find(b => b.station === 'fire');
    player = makeVehicle('fire', st.x - 6, st.z + 4 + S / 2 + LANE, Math.PI / 2);
    banner('Bombeiros, vamos apagar fogos! 🚒', 3);
    sfx.horn();
    after(1.5, spawnFire);
  }
  player.body.addEventListener('collide', onPlayerCollide);
}
function goMenu() {
  clearMission();
  mode = 'menu';
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  ui.menu.classList.remove('hidden');
  for (const e of [ui.hud, ui.left, ui.right, ui.help, ui.banner]) e.classList.add('hidden');
  updateStars();
}
function onPlayerCollide(e) {
  const imp = Math.abs(e.contact.getImpactVelocityAlongNormal());
  const other = e.body.userData;
  if (imp > 2.5) sfx.crash(imp);
  else if (imp > 0.8) sfx.bonk();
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
  // nasce num cruzamento longe do jogador
  const pp = player.body.position;
  let best = null;
  for (let tries = 0; tries < 30; tries++) {
    const n = [Math.floor(Math.random() * (N + 1)), Math.floor(Math.random() * (N + 1))];
    const p = nodePos(...n);
    if (Math.hypot(p.x - pp.x, p.z - pp.z) > 90) { best = n; break; }
  }
  robber = spawnAICar('robber', best || [0, 0]);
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
  const pp = player.body.position;
  const far = (x, z) => Math.hypot(x - pp.x, z - pp.z) > 45;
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
    const choices = buildings.filter(b => !b.station && b.sx !== 0 && far(b.x, b.z));
    const b = pick(choices.length ? choices : buildings.filter(b => !b.station));
    const pts = [];
    const fx = b.x + (b.sx || 1) * (b.w / 2 + 0.3), fz = b.z + (b.sz || 1) * (b.d / 2 + 0.3);
    const hs = [2.5, Math.min(b.h * 0.45, 12), Math.min(b.h - 1.5, 20)].filter((y, i, a) => i === 0 || y > a[i - 1] + 2);
    for (const y of hs) {
      pts.push({ x: fx, y, z: b.z + (b.sz || 1) * b.d * 0.15, hp: 1, r: 3, size: 2.4 });
      pts.push({ x: b.x + (b.sx || 1) * b.w * 0.15, y, z: fz, hp: 1, r: 3, size: 2.4 });
    }
    pts.push({ x: b.x, y: b.h + 0.5, z: b.z, hp: 1, r: 4, size: 2.4, roof: true });
    fire = { kind: 'building', points: pts, building: b };
    // o prédio fica escurecido e a brilhar
    fire.char = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, b.h + 0.2, b.d + 0.4), burnMat);
    fire.char.position.set(b.x, b.h / 2, b.z); scene.add(fire.char);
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
  if (!player) return null;
  const pp = player.body.position;
  let best = null, bd = Infinity;
  for (const f of fires) for (const p of f.points) {
    if (p.hp <= 0) continue;
    firePointPos(p);
    const d = Math.hypot(p.x - pp.x, p.z - pp.z) + (p.roof ? 6 : 0);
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
function spray(dt) {
  const t = nearestFirePoint();
  const b = player.body, f = forwardOf(b);
  const nx = b.position.x + f.x * 1.8, ny = b.position.y + 2.2, nz = b.position.z + f.z * 1.8;
  // mira automática no fogo mais perto (se estiver ao alcance)
  let vx, vy, vz;
  if (t && t.d < 32) {
    const p = t.p, dx = p.x - nx, dz = p.z - nz, dh = Math.hypot(dx, dz), dy = p.y - ny;
    const T = clamp(dh / 22, 0.35, 1.6);
    vx = dx / T; vz = dz / T; vy = (dy + 0.5 * 18 * T * T) / T;
  } else { vx = f.x * 20; vz = f.z * 20; vy = 6; }
  const n = Math.ceil(dt * 140);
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
// Controlo do jogador
// ============================================================
function controlPlayer(dt) {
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
function updateCamera(dt) {
  if (!player) {
    const a = performance.now() / 20000;
    camera.position.set(Math.cos(a) * 170, 95, Math.sin(a) * 170); camera.lookAt(0, 0, 0);
    sun.position.copy(SUN_DIR).multiplyScalar(150); sun.target.position.set(0, 0, 0);
    return;
  }
  const b = player.body, f = forwardOf(b);
  const dist = player.kind === 'fire' ? 17 : 13, height = player.kind === 'fire' ? 8.5 : 6.5;
  const look = Math.max(0, player.speed) * 0.15;
  const desired = new THREE.Vector3(b.position.x - f.x * dist, height, b.position.z - f.z * dist);
  // não deixar a câmara entrar dentro dos prédios: aproxima-a do carro
  for (let k = 1; k <= 12; k++) {
    const u = k / 12, px = b.position.x - f.x * dist * u, pz = b.position.z - f.z * dist * u, py = 1.5 + (height - 1.5) * u;
    if (buildings.some(B => py < B.h + 1 && Math.abs(px - B.x) < B.w / 2 + 0.8 && Math.abs(pz - B.z) < B.d / 2 + 0.8)) {
      const u2 = Math.max(0.25, (k - 1) / 12);
      desired.set(b.position.x - f.x * dist * u2, Math.max(height * 0.8, 1.5 + (height - 1.5) * u2 + 2), b.position.z - f.z * dist * u2);
      break;
    }
  }
  camera.position.lerp(desired, Math.min(1, dt * 4));
  camera.lookAt(b.position.x + f.x * (4 + look), 1.5, b.position.z + f.z * (4 + look));
  sun.position.set(b.position.x + SUN_DIR.x * 150, SUN_DIR.y * 150, b.position.z + SUN_DIR.z * 150); sun.target.position.set(b.position.x, 0, b.position.z);
}

// ============================================================
// Minimapa
// ============================================================
const miniBg = document.createElement('canvas'); miniBg.width = miniBg.height = 200;
{
  const g = miniBg.getContext('2d'), sc = 200 / (2 * (HALF + 10)), mp = (v) => (v + HALF + 10) * sc;
  g.fillStyle = '#6ab04c'; g.fillRect(0, 0, 200, 200);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const k = blockKind[i][j];
    g.fillStyle = k === 'park' ? '#81c784' : k === 'police' ? '#1e88e5' : k === 'fire' ? '#e53935' : '#cfc8b8';
    g.fillRect(mp(blockCenter(i) - 20), mp(blockCenter(j) - 20), 40 * sc, 40 * sc);
  }
  g.fillStyle = '#555';
  for (let k = 0; k <= N; k++) { g.fillRect(mp(roadPos(k) - 6), mp(-HALF - 6), 12 * sc, (2 * HALF + 12) * sc); g.fillRect(mp(-HALF - 6), mp(roadPos(k) - 6), (2 * HALF + 12) * sc, 12 * sc); }
}
const miniCtx = ui.mini.getContext('2d');
function drawMinimap(t) {
  const g = miniCtx, sc = 200 / (2 * (HALF + 10)), mp = (v) => (v + HALF + 10) * sc;
  g.drawImage(miniBg, 0, 0);
  for (const v of vehicles) { if (v === player || v === robber) continue; g.fillStyle = '#eeeeee'; g.fillRect(mp(v.body.position.x) - 1.5, mp(v.body.position.z) - 1.5, 3, 3); }
  const blink = Math.floor(t * 4) % 2 === 0;
  if (robber) { g.fillStyle = blink ? '#000' : '#ffd600'; g.beginPath(); g.arc(mp(robber.body.position.x), mp(robber.body.position.z), 6, 0, 7); g.fill(); }
  for (const f of fires) for (const p of f.points) if (p.hp > 0) { firePointPos(p); g.fillStyle = blink ? '#ff3d00' : '#ffd600'; g.beginPath(); g.arc(mp(p.x), mp(p.z), 6, 0, 7); g.fill(); break; }
  if (player) {
    const b = player.body, a = yawOf(b);
    g.save(); g.translate(mp(b.position.x), mp(b.position.z)); g.rotate(-a + Math.PI);
    g.fillStyle = player.kind === 'fire' ? '#ff1744' : '#2979ff'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}

// ============================================================
// Ciclo principal
// ============================================================
let last = performance.now(), time = 0, miniT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  for (const tm of timers) tm.t -= dt;
  const due = timers.filter(tm => tm.t <= 0); timers = timers.filter(tm => tm.t > 0); due.forEach(tm => tm.fn());
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) ui.banner.classList.add('hidden'); }

  updateLights(time);
  if (player) controlPlayer(dt);
  for (const v of vehicles) if (v.ai) aiThink(v, dt, time);
  world.step(1 / 60, dt, 4);
  for (const v of vehicles) {
    syncMesh(v);
    // carros que ficaram presos ou caíram voltam ao trânsito
    if (v.ai && v.kind === 'car') {
      if (Math.abs(v.speed) < 0.3 && v.stunned <= 0) v.stuck = (v.stuck || 0) + dt; else v.stuck = 0;
      if (v.stuck > 25 && (!player || Math.hypot(v.body.position.x - player.body.position.x, v.body.position.z - player.body.position.z) > 60)) {
        removeVehicle(v); spawnAICar(); break;
      }
    }
  }
  syncProps();
  updatePeds(dt, time);

  // luzes a piscar
  for (const v of [player, robber]) {
    if (!v || !v.mesh.userData.lights) continue;
    const on = Math.floor(time * 6) % 2 === 0;
    v.mesh.userData.lights[0].material.color.set(on ? '#2979ff' : '#0d2a66');
    v.mesh.userData.lights[1].material.color.set(on ? '#4a0a14' : '#ff1744');
  }

  if (mode === 'police' && robber && !robber.caught) {
    const d = Math.hypot(robber.body.position.x - player.body.position.x, robber.body.position.z - player.body.position.z);
    // também apanha se ficar mesmo encostado ao ladrão durante um bocadinho
    if (d < 7) { catchT += dt; if (catchT > 1.5) catchRobber(); } else catchT = Math.max(0, catchT - dt);
  }
  if (mode === 'fire') {
    updateFires(dt);
    const nf = nearestFirePoint();
    const autoSpray = nf && nf.d < 26 && Math.abs(player.speed) < 4;
    if (sprayOn || keys.has('action') || autoSpray) spray(dt);
  }
  firePS.update(dt, 1.5, -0.4);
  smokePS.update(dt, 0.8, 2.2);
  waterPS.update(dt, -18, 0.6, (i) => waterHit(i));

  // seta para o objetivo
  let target = null;
  if (robber && !robber.caught) target = robber.body.position;
  else if (mode === 'fire') { const nf = nearestFirePoint(); if (nf) target = nf.p; }
  updateGuide(target);

  if (mode !== 'menu' && (miniT -= dt) <= 0) { miniT = 0.1; drawMinimap(time); }
  updateCamera(dt);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ============================================================
// Controlos: teclado, botões de toque
// ============================================================
const KEYMAP = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right',
  W: 'up', S: 'down', A: 'left', D: 'right', ' ': 'action' };
addEventListener('keydown', (e) => {
  audio();
  if (e.key === 'Escape') { if (mode !== 'menu') goMenu(); return; }
  const k = KEYMAP[e.key]; if (!k) return;
  e.preventDefault();
  if (k === 'action' && !keys.has('action')) doAction();
  keys.add(k);
});
addEventListener('keyup', (e) => { const k = KEYMAP[e.key]; if (k) keys.delete(k); });
addEventListener('blur', () => keys.clear());
function doAction() {
  if (mode === 'police' && (time - sirenT > 2)) { sirenT = time; sfx.siren(); }
}
document.querySelectorAll('.ctl button').forEach((btn) => {
  const k = btn.dataset.key;
  const down = (e) => { e.preventDefault(); audio(); btn.classList.add('on'); if (k === 'action') doAction(); keys.add(k); btn.setPointerCapture?.(e.pointerId); };
  const up = () => { btn.classList.remove('on'); keys.delete(k); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
});
document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { audio(); sfx.tap(); start(b.dataset.mode); }));
$('btnHome').addEventListener('click', goMenu);
$('btnSound').addEventListener('click', () => {
  soundOn = !soundOn; $('btnSound').textContent = soundOn ? '🔊' : '🔇';
  if (!soundOn && 'speechSynthesis' in window) speechSynthesis.cancel();
});
document.addEventListener('contextmenu', (e) => e.preventDefault());

// usado só nos testes automáticos
window.__cidade3d = { renderer, get player() { return player; }, get robber() { return robber; }, get fires() { return fires; }, keys, vehicles, peds, get mode() { return mode; } };

updateStars();
$('loading').classList.add('hidden');
ui.menu.classList.remove('hidden');
requestAnimationFrame(frame);
