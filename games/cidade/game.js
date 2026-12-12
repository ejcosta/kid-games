// Cidade dos Heróis — um jogo para o João.
// Sem dependências, sem rede, sem publicidade. Tudo é desenhado no canvas.
'use strict';
(() => {
  // ---------- Constantes do mapa ----------
  const T = 48;            // tamanho de um quadrado (px lógicos)
  const COLS = 21, ROWS = 13;
  const W = COLS * T, H = ROWS * T;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const DIR_LIST = Object.values(DIRS);

  // Quarteirões: 5 x 3, cada um com um terreno de 3x3 quadrados.
  const LOTS = [];
  for (let by = 0; by < 3; by++) {
    for (let bx = 0; bx < 5; bx++) {
      LOTS.push({ idx: LOTS.length, tx: bx * 4 + 1, ty: by * 4 + 1, cx: bx * 4 + 2, cy: by * 4 + 2 });
    }
  }
  const SPECIAL = { 0: 'policia', 4: 'espaco', 7: 'parque', 14: 'bombeiros' };
  const DEFAULT_LOTS = { 2: 'casa', 5: 'predio', 9: 'casa', 11: 'escola', 12: 'hospital' };
  const BUILD_TYPES = {
    casa: { emoji: '🏠', color: '#e53935', name: 'Casa' },
    predio: { emoji: '🏢', color: '#1e88e5', name: 'Prédio' },
    hospital: { emoji: '🏥', color: '#eceff1', name: 'Hospital' },
    escola: { emoji: '🏫', color: '#fdd835', name: 'Escola' },
  };

  const isRoad = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS && (x % 4 === 0 || y % 4 === 0);

  // ---------- Gravar progresso ----------
  const SAVE_KEY = 'cidade-dos-herois-v1';
  let save = { stars: 0, lots: {} };
  try { save = Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* ignora */ }
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignora */ } };
  const lotType = (i) => SPECIAL[i] || save.lots[i] || DEFAULT_LOTS[i] || 'vazio';

  // ---------- Canvas ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let dpr = 1, scale = 1, offX = 0, offY = 0;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    scale = Math.min(innerWidth / W, innerHeight / H);
    offX = (innerWidth - W * scale) / 2;
    offY = (innerHeight - H * scale) / 2;
  }
  addEventListener('resize', resize);
  resize();
  const toLogical = (e) => ({ x: (e.clientX - offX) / scale, y: (e.clientY - offY) / scale });

  // ---------- Elementos HTML ----------
  const $ = (id) => document.getElementById(id);
  const menu = $('menu'), hud = $('hud'), pad = $('pad'), banner = $('banner'), picker = $('picker');

  // ---------- Som e voz ----------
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
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  const sfx = {
    star() { tone(784, 0.12, 'triangle', 0.2); tone(1046, 0.12, 'triangle', 0.2, 0.1); tone(1568, 0.3, 'triangle', 0.2, 0.2); },
    siren() { for (let i = 0; i < 4; i++) tone(i % 2 ? 640 : 880, 0.28, 'square', 0.04, i * 0.3); },
    horn() { tone(330, 0.25, 'sawtooth', 0.06); tone(415, 0.25, 'sawtooth', 0.05); },
    clack() { tone(420, 0.07, 'square', 0.08, 0, 160); },
    pop() { tone(600, 0.1, 'sine', 0.15, 0, 1200); },
    tap() { tone(520, 0.05, 'triangle', 0.08); },
    whoosh() { tone(120, 1.2, 'sawtooth', 0.05, 0, 600); },
  };
  let voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const vs = speechSynthesis.getVoices();
    voice = vs.find(v => /pt[-_]PT/i.test(v.lang)) || vs.find(v => /^pt/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(text) {
    if (!soundOn || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/\p{Extended_Pictographic}|️/gu, '').trim());
      u.lang = 'pt-PT'; if (voice) u.voice = voice; u.rate = 1;
      speechSynthesis.speak(u);
    } catch (e) { /* ignora */ }
  }
  let bannerTimer = 0;
  function showBanner(text, ms = 2600, speak = true) {
    banner.textContent = text;
    banner.classList.remove('hidden');
    banner.style.opacity = 1;
    bannerTimer = ms / 1000;
    if (speak) say(text);
  }

  // ---------- Estrelas ----------
  function addStar() {
    save.stars++; persist(); updateStars(); sfx.star();
  }
  function updateStars() {
    $('menuStars').textContent = save.stars;
    $('hudStars').textContent = '⭐ ' + save.stars;
  }

  // ---------- Partículas ----------
  let parts = [];
  function burst(x, y, n, colors, speed = 220, life = 1, size = 6, gravity = 300) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, life, max: life,
        color: colors[i % colors.length], r: size * (0.5 + Math.random()), g: gravity });
    }
  }
  const CONFETTI = ['#f44336', '#ffeb3b', '#4caf50', '#2196f3', '#ff9800', '#e91e63'];
  function updateParts(dt) {
    for (const p of parts) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    parts = parts.filter(p => p.life > 0);
  }
  function drawParts() {
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Desenho: utilitários ----------
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const c = (v) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
    return '#' + [c(n >> 16), c((n >> 8) & 255), c(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  // Pinos de Lego vistos de cima
  function studsTop(g, x, y, w, h, color, cols, rows) {
    const sx = w / cols, sy = h / rows, r = Math.min(sx, sy) * 0.3;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const cx = x + sx * (i + 0.5), cy = y + sy * (j + 0.5);
      g.fillStyle = shade(color, -0.12); g.beginPath(); g.arc(cx + 1.5, cy + 1.5, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = shade(color, 0.08); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    }
  }
  function emoji(g, ch, x, y, size) {
    g.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ch, x, y);
  }
  function label(g, text, x, y, size, color = '#fff') {
    g.font = `bold ${size}px "Trebuchet MS",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.5)'; g.strokeText(text, x, y);
    g.fillStyle = color; g.fillText(text, x, y);
  }

  // ---------- Cidade (desenhada uma vez para uma imagem em cache) ----------
  const cityCache = document.createElement('canvas');
  cityCache.width = W * 2; cityCache.height = H * 2;
  function renderCity() {
    const g = cityCache.getContext('2d');
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = '#7cb342'; g.fillRect(0, 0, W, H);
    // estradas
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (!isRoad(x, y)) continue;
      g.fillStyle = '#546e7a'; g.fillRect(x * T, y * T, T, T);
    }
    g.strokeStyle = '#fff59d'; g.lineWidth = 3; g.setLineDash([12, 12]);
    for (let y = 0; y < ROWS; y += 4) { g.beginPath(); g.moveTo(0, y * T + T / 2); g.lineTo(W, y * T + T / 2); g.stroke(); }
    for (let x = 0; x < COLS; x += 4) { g.beginPath(); g.moveTo(x * T + T / 2, 0); g.lineTo(x * T + T / 2, H); g.stroke(); }
    g.setLineDash([]);
    // cruzamentos (limpar as linhas) com passadeiras
    for (let y = 0; y < ROWS; y += 4) for (let x = 0; x < COLS; x += 4) {
      g.fillStyle = '#546e7a'; g.fillRect(x * T, y * T, T, T);
      g.fillStyle = 'rgba(255,255,255,.55)';
      for (let k = 0; k < 4; k++) {
        if (x > 0) g.fillRect(x * T - 7, y * T + 4 + k * 11, 5, 7);
        if (x < COLS - 1) g.fillRect(x * T + T + 2, y * T + 4 + k * 11, 5, 7);
        if (y > 0) g.fillRect(x * T + 4 + k * 11, y * T - 7, 7, 5);
        if (y < ROWS - 1) g.fillRect(x * T + 4 + k * 11, y * T + T + 2, 7, 5);
      }
    }
    for (const lot of LOTS) drawLot(g, lot, lotType(lot.idx));
  }

  function drawLot(g, lot, type) {
    const x0 = lot.tx * T, y0 = lot.ty * T, s = 3 * T;
    g.fillStyle = '#cfd8dc'; g.fillRect(x0, y0, s, s); // passeio
    const ix = x0 + 8, iy = y0 + 8, is = s - 16;
    const cx = x0 + s / 2, cy = y0 + s / 2;
    if (type === 'vazio') {
      g.fillStyle = '#a1887f'; g.fillRect(ix, iy, is, is);
      g.fillStyle = '#8d6e63';
      for (let k = 0; k < 6; k++) g.fillRect(ix + 6 + k * 21, iy + 10 + (k % 2) * 60, 12, 30);
      g.strokeStyle = '#ffb300'; g.lineWidth = 4; g.setLineDash([10, 8]); g.strokeRect(ix + 2, iy + 2, is - 4, is - 4); g.setLineDash([]);
      emoji(g, '🚧', cx, cy, 52);
      return;
    }
    g.fillStyle = '#8bc34a'; g.fillRect(ix, iy, is, is);
    if (type === 'parque') {
      g.fillStyle = '#4fc3f7'; g.beginPath(); g.ellipse(cx + 18, cy + 22, 38, 24, 0, 0, Math.PI * 2); g.fill();
      for (const [tx, ty] of [[-38, -38], [0, -44], [38, -30], [-40, 10], [-20, 42]]) {
        g.fillStyle = '#2e7d32'; g.beginPath(); g.arc(cx + tx, cy + ty, 17, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#43a047'; g.beginPath(); g.arc(cx + tx - 4, cy + ty - 4, 10, 0, Math.PI * 2); g.fill();
      }
      emoji(g, '🦆', cx + 18, cy + 20, 26);
      return;
    }
    if (type === 'espaco') {
      g.fillStyle = '#90a4ae'; g.fillRect(ix, iy, is, is);
      g.fillStyle = '#607d8b'; g.beginPath(); g.arc(cx, cy, 54, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#ffeb3b'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 44, 0, Math.PI * 2); g.stroke();
      emoji(g, '🚀', cx, cy, 56);
      return;
    }
    const colors = { policia: '#1565c0', bombeiros: '#c62828' };
    const color = colors[type] || BUILD_TYPES[type].color;
    const bx = ix + 10, byy = iy + 10, bs = is - 20;
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(bx + 6, byy + 6, bs, bs);
    g.fillStyle = color; g.fillRect(bx, byy, bs, bs);
    studsTop(g, bx, byy, bs, bs, color, 4, 4);
    if (type === 'policia' || type === 'bombeiros') {
      g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.arc(cx, cy - 10, 34, 0, Math.PI * 2); g.fill();
      emoji(g, type === 'policia' ? '🚓' : '🚒', cx, cy - 8, 44);
      label(g, type === 'policia' ? 'POLÍCIA' : 'BOMBEIROS', cx, cy + 42, 15);
      return;
    }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(cx, cy, 36, 0, Math.PI * 2); g.fill();
    emoji(g, BUILD_TYPES[type].emoji, cx, cy + 2, 50);
  }

  // ---------- Veículos ----------
  function makeVehicle(kind, x, y, speed) {
    return { kind, x, y, tx: x, ty: y, dx: 1, dy: 0, moving: false, want: null, cruise: false, path: null, speed, ang: 0 };
  }
  function stepVehicle(v, dt, choose) {
    let dist = v.speed * dt, guard = 0;
    while (dist > 1e-6 && guard++ < 8) {
      if (v.moving) {
        const rem = Math.abs(v.tx - v.x) + Math.abs(v.ty - v.y);
        if (rem <= dist) { v.x = v.tx; v.y = v.ty; dist -= rem; v.moving = false; }
        else { v.x += v.dx * dist; v.y += v.dy * dist; dist = 0; }
      } else {
        const d = choose(v);
        if (!d) break;
        v.dx = d[0]; v.dy = d[1]; v.tx = v.x + d[0]; v.ty = v.y + d[1]; v.moving = true;
      }
    }
    // rodar suavemente para a direção
    const target = Math.atan2(v.dy, v.dx);
    let diff = target - v.ang;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.ang += diff * Math.min(1, dt * 14);
  }
  function playerChoose(v) {
    if (v.chase && robber) { // perseguir o ladrão automaticamente
      const p = findPath(v.x, v.y, robber.moving ? robber.tx : robber.x, robber.moving ? robber.ty : robber.y);
      if (p && p.length) return [p[0][0] - v.x, p[0][1] - v.y];
    }
    if (v.path && v.path.length) {
      const n = v.path.shift();
      return [n[0] - v.x, n[1] - v.y];
    }
    v.path = null;
    if (v.want && isRoad(v.x + v.want[0], v.y + v.want[1])) return v.want;
    if (v.cruise && isRoad(v.x + v.dx, v.y + v.dy)) return [v.dx, v.dy];
    v.cruise = false;
    return null;
  }
  function setWant(v, d) {
    if (!v) return;
    v.path = null; v.chase = false; v.want = d; v.cruise = true;
    if (v.moving && d[0] === -v.dx && d[1] === -v.dy) { // dar meia-volta a meio do caminho
      v.tx -= v.dx; v.ty -= v.dy; v.dx = d[0]; v.dy = d[1];
    }
  }
  // Caminho mais curto pelas estradas (para tocar no ecrã e ir até lá)
  function findPath(sx, sy, gx, gy) {
    const key = (x, y) => y * COLS + x;
    const prev = new Map([[key(sx, sy), null]]);
    const q = [[sx, sy]];
    while (q.length) {
      const [x, y] = q.shift();
      if (x === gx && y === gy) break;
      for (const [dx, dy] of DIR_LIST) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (isRoad(nx, ny) && !prev.has(k)) { prev.set(k, [x, y]); q.push([nx, ny]); }
      }
    }
    if (!prev.has(key(gx, gy))) return null;
    const path = [];
    let cur = [gx, gy];
    while (cur && !(cur[0] === sx && cur[1] === sy)) { path.unshift(cur); cur = prev.get(key(cur[0], cur[1])); }
    return path;
  }
  function nearestRoad(px, py) {
    let best = null, bd = Infinity;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (!isRoad(x, y)) continue;
      const d = Math.hypot((x + 0.5) * T - px, (y + 0.5) * T - py);
      if (d < bd) { bd = d; best = [x, y]; }
    }
    return best;
  }
  function driveTo(v, px, py) {
    const goal = nearestRoad(px, py);
    const sx = v.moving ? v.tx : v.x, sy = v.moving ? v.ty : v.y;
    const p = findPath(sx, sy, goal[0], goal[1]);
    if (p) { v.path = p; v.want = null; v.cruise = false; markers.push({ x: (goal[0] + 0.5) * T, y: (goal[1] + 0.5) * T, t: 1 }); }
  }
  let markers = [];

  function drawVehicle(v, t) {
    const px = (v.x + 0.5) * T, py = (v.y + 0.5) * T;
    ctx.save(); ctx.translate(px, py); ctx.rotate(v.ang); ctx.scale(1.3, 1.3);
    const flash = Math.floor(t * 6) % 2 === 0;
    if (v.kind === 'police') {
      ctx.fillStyle = 'rgba(0,0,0,.3)'; rr(ctx, -18, -9, 38, 22, 6); ctx.fill();
      ctx.fillStyle = '#fafafa'; rr(ctx, -19, -11, 38, 22, 6); ctx.fill();
      ctx.fillStyle = '#1565c0'; ctx.fillRect(-6, -11, 10, 22);
      ctx.fillStyle = '#263238'; ctx.fillRect(7, -8, 5, 16); ctx.fillRect(-14, -8, 4, 16);
      ctx.fillStyle = flash ? '#ff1744' : '#2979ff'; ctx.fillRect(-3, -9, 5, 9);
      ctx.fillStyle = flash ? '#2979ff' : '#ff1744'; ctx.fillRect(-3, 0, 5, 9);
      ctx.fillStyle = '#ffee58'; ctx.fillRect(16, -9, 3, 5); ctx.fillRect(16, 4, 3, 5);
      ctx.globalAlpha = 0.25; ctx.fillStyle = flash ? '#ff1744' : '#2979ff';
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    } else if (v.kind === 'fire') {
      ctx.fillStyle = 'rgba(0,0,0,.3)'; rr(ctx, -22, -10, 48, 24, 5); ctx.fill();
      ctx.fillStyle = '#e53935'; rr(ctx, -24, -12, 48, 24, 5); ctx.fill();
      ctx.fillStyle = '#b71c1c'; ctx.fillRect(10, -12, 14, 24);
      ctx.fillStyle = '#263238'; ctx.fillRect(16, -9, 5, 18);
      ctx.fillStyle = '#cfd8dc'; ctx.fillRect(-21, -5, 28, 10);
      ctx.fillStyle = '#78909c'; for (let k = 0; k < 6; k++) ctx.fillRect(-19 + k * 5, -5, 2, 10);
      ctx.fillStyle = flash ? '#2979ff' : '#ffee58'; ctx.fillRect(11, -11, 4, 5);
      ctx.fillStyle = flash ? '#ffee58' : '#2979ff'; ctx.fillRect(11, 6, 4, 5);
    } else if (v.kind === 'robber') {
      ctx.fillStyle = 'rgba(0,0,0,.3)'; rr(ctx, -16, -8, 34, 20, 6); ctx.fill();
      ctx.fillStyle = '#37474f'; rr(ctx, -17, -10, 34, 20, 6); ctx.fill();
      ctx.fillStyle = '#000'; ctx.fillRect(5, -7, 5, 14); ctx.fillRect(-12, -7, 4, 14);
      ctx.fillStyle = '#ff7043'; ctx.fillRect(-17, -8, 2, 4); ctx.fillRect(-17, 4, 2, 4);
    }
    ctx.restore();
    if (v.kind === 'robber') emoji(ctx, '💰', px, py - 30 + Math.sin(t * 6) * 3, 22);
  }

  // ---------- Fogo ----------
  function drawFire(lot, amt, t) {
    const cx = (lot.cx + 0.5) * T, cy = (lot.cy + 0.5) * T;
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + t;
      const fx = cx + Math.cos(a) * 26 * amt, fy = cy + Math.sin(a * 1.3) * 22 * amt;
      const h = (36 + Math.sin(t * 12 + i * 2) * 10) * (0.4 + amt * 0.6);
      flame(fx, fy, h);
    }
    flame(cx, cy, (58 + Math.sin(t * 9) * 10) * (0.4 + amt * 0.6));
    // fumo
    ctx.fillStyle = 'rgba(80,80,80,.35)';
    for (let i = 0; i < 3; i++) {
      const k = (t * 0.7 + i / 3) % 1;
      ctx.beginPath(); ctx.arc(cx + Math.sin(k * 6 + i) * 10, cy - 40 - k * 50, (10 + k * 18) * amt, 0, Math.PI * 2); ctx.fill();
    }
  }
  function flame(x, y, h) {
    const grd = ctx.createRadialGradient(x, y, 2, x, y - h * 0.3, h);
    grd.addColorStop(0, '#fff59d'); grd.addColorStop(0.4, '#ffb300'); grd.addColorStop(1, 'rgba(244,67,54,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.moveTo(x - h * 0.45, y);
    ctx.quadraticCurveTo(x - h * 0.4, y - h * 0.8, x, y - h * 1.2);
    ctx.quadraticCurveTo(x + h * 0.4, y - h * 0.8, x + h * 0.45, y);
    ctx.quadraticCurveTo(x, y + h * 0.35, x - h * 0.45, y);
    ctx.fill();
  }

  // ---------- Estado do jogo ----------
  let mode = 'menu';
  let player = null, robber = null, fires = [], timers = [];
  let time = 0;
  const after = (s, fn) => timers.push({ t: s, fn });

  function clearScene() {
    player = null; robber = null; fires = []; timers = []; parts = []; markers = [];
    picker.classList.add('hidden');
  }

  function startMode(m) {
    clearScene();
    mode = m;
    menu.classList.add('hidden');
    hud.classList.remove('hidden');
    pad.classList.toggle('hidden', !(m === 'police' || m === 'fire' || m === 'space'));
    renderCity();
    if (m === 'police') {
      player = makeVehicle('police', 4, 3, 3.6);
      player.dx = 0; player.dy = 1; player.ang = Math.PI / 2;
      sfx.siren();
      showBanner('Apanha o ladrão! 🚓');
      after(1.2, spawnRobber);
    } else if (m === 'fire') {
      player = makeVehicle('fire', 16, 11, 3.4);
      player.dx = 0; player.dy = -1; player.ang = -Math.PI / 2;
      sfx.horn();
      showBanner('Apaga o fogo! 🚒');
      after(1.5, spawnFire);
    } else if (m === 'build') {
      showBanner('Toca num terreno 🚧');
    } else if (m === 'space') {
      startSpace();
    }
  }

  function goMenu() {
    clearScene();
    mode = 'menu';
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    menu.classList.remove('hidden');
    hud.classList.add('hidden'); pad.classList.add('hidden'); banner.classList.add('hidden');
    updateStars();
  }

  // ---------- Polícia ----------
  function spawnRobber() {
    const spots = [];
    for (let y = 0; y < ROWS; y += 4) for (let x = 0; x < COLS; x += 4) {
      if (Math.hypot(x - player.x, y - player.y) > 9) spots.push([x, y]);
    }
    const [x, y] = spots[Math.floor(Math.random() * spots.length)];
    robber = makeVehicle('robber', x, y, 2.2);
    if (player) player.chase = false;
    sfx.siren();
  }
  function robberChoose(v) {
    let opts = DIR_LIST.filter(d => isRoad(v.x + d[0], v.y + d[1]) && !(d[0] === -v.dx && d[1] === -v.dy));
    if (!opts.length) opts = DIR_LIST.filter(d => isRoad(v.x + d[0], v.y + d[1]));
    let best = opts[0], bs = -Infinity;
    for (const d of opts) {
      const s = Math.hypot(v.x + d[0] - player.x, v.y + d[1] - player.y) + Math.random() * 7;
      if (s > bs) { bs = s; best = d; }
    }
    return best;
  }
  function updatePolice(dt) {
    stepVehicle(player, dt, playerChoose);
    if (robber) {
      stepVehicle(robber, dt, robberChoose);
      if (Math.hypot(robber.x - player.x, robber.y - player.y) < 0.8) {
        burst((robber.x + 0.5) * T, (robber.y + 0.5) * T, 40, ['#ffd54f', '#fff176', '#2979ff', '#ff1744']);
        robber = null;
        addStar();
        const msgs = ['Apanhado! 👮', 'Boa! Ladrão apanhado! ⭐', 'Muito bem, polícia! 🚓'];
        showBanner(msgs[Math.floor(Math.random() * msgs.length)]);
        after(2.6, spawnRobber);
      }
    }
  }

  // ---------- Bombeiros ----------
  function spawnFire() {
    const busy = new Set(fires.map(f => f.lot.idx));
    const options = LOTS.filter(l => !busy.has(l.idx) && !['vazio', 'policia', 'bombeiros'].includes(lotType(l.idx)));
    if (!options.length) return;
    fires.push({ lot: options[Math.floor(Math.random() * options.length)], amt: 1 });
    tone(700, 0.4, 'sawtooth', 0.05, 0, 400);
  }
  let spraying = null;
  function updateFire(dt) {
    stepVehicle(player, dt, playerChoose);
    spraying = null;
    for (const f of fires) {
      const d = Math.hypot(f.lot.cx - player.x, f.lot.cy - player.y);
      if (d < 2.6) {
        spraying = f;
        f.amt -= dt * 0.45;
        const sx = (player.x + 0.5) * T, sy = (player.y + 0.5) * T;
        const tx = (f.lot.cx + 0.5) * T, ty = (f.lot.cy + 0.5) * T;
        for (let i = 0; i < 3; i++) {
          const k = 0.8 + Math.random() * 0.4;
          parts.push({ x: sx, y: sy, vx: (tx - sx) * 1.6 * k + (Math.random() - 0.5) * 40, vy: (ty - sy) * 1.6 * k + (Math.random() - 0.5) * 40,
            life: 0.6, max: 0.6, color: Math.random() < 0.5 ? '#4fc3f7' : '#e1f5fe', r: 4 + Math.random() * 3, g: 0 });
        }
        break;
      }
    }
    const done = fires.filter(f => f.amt <= 0);
    for (const f of done) {
      burst((f.lot.cx + 0.5) * T, (f.lot.cy + 0.5) * T, 30, ['#b3e5fc', '#4fc3f7', '#fff'], 180, 0.9, 6, 100);
      addStar();
      const msgs = ['Fogo apagado! 💧', 'Boa, bombeiro! ⭐', 'Salvaste a cidade! 🚒'];
      showBanner(msgs[Math.floor(Math.random() * msgs.length)]);
    }
    if (done.length) {
      fires = fires.filter(f => f.amt > 0);
      // com mais estrelas podem aparecer dois fogos de uma vez
      after(2.2, () => { spawnFire(); if (save.stars >= 10 && Math.random() < 0.4) spawnFire(); });
    }
  }

  // ---------- Construir (vista da cidade) ----------
  let pickLot = null;
  function cityTap(p) {
    if (mode === 'build') {
      const lot = LOTS.find(l => p.x >= l.tx * T && p.x < (l.tx + 3) * T && p.y >= l.ty * T && p.y < (l.ty + 3) * T);
      if (!lot) return;
      if (SPECIAL[lot.idx]) { sfx.tap(); return; }
      pickLot = lot; sfx.pop();
      picker.classList.remove('hidden');
      say('O que vamos construir?');
    } else if (player) {
      sfx.tap();
      if (robber && Math.hypot((robber.x + 0.5) * T - p.x, (robber.y + 0.5) * T - p.y) < T * 1.6) {
        player.chase = true; player.path = null; player.want = null;
        markers.push({ x: (robber.x + 0.5) * T, y: (robber.y + 0.5) * T, t: 1 });
        return;
      }
      player.chase = false;
      driveTo(player, p.x, p.y);
    }
  }

  // ---------- Construir (montar peças) ----------
  // Cada letra é uma peça de 2 pinos. Lido de cima para baixo.
  const PLANS = {
    casa: ['  O  ', ' OOO ', 'OOOOO', 'RWRWR', 'RRRRR', 'RWDWR', 'RRDRR'],
    predio: ['YYYY', 'BWWB', 'BBBB', 'BWWB', 'BBBB', 'BWWB', 'BBBB', 'BDDB'],
    hospital: [' wRw ', 'wRRRw', 'wwRww', 'WwWwW', 'wwwww', 'WwDwW', 'wwDww'],
    escola: ['  G  ', ' YYY ', 'YYYYY', 'YWYWY', 'YYYYY', 'YWDWY', 'YYDYY'],
  };
  const BRICK_COLORS = { R: '#e53935', O: '#fb8c00', W: '#81d4fa', D: '#6d4c41', B: '#1e88e5', Y: '#fdd835',
    w: '#f5f5f5', G: '#43a047' };
  const BW = 64, BH = 38, BASE_Y = H - 70;
  let build = null;
  function startBuild(type) {
    picker.classList.add('hidden');
    const rows = PLANS[type];
    const cols = Math.max(...rows.map(r => r.length));
    const left = W / 2 - (cols * BW) / 2;
    const bricks = [];
    for (let level = 0; level < rows.length; level++) {
      const row = rows[rows.length - 1 - level];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === ' ') continue;
        bricks.push({ ch: row[c], color: BRICK_COLORS[row[c]], x: left + c * BW, y: BASE_Y - (level + 1) * BH });
      }
    }
    build = { type, lot: pickLot, bricks, placed: 0, falling: null, done: false, holding: false, holdT: 0 };
    mode = 'buildScene';
    pad.classList.add('hidden');
    showBanner('Toca para pôr as peças! 🧱');
  }
  function dropBrick() {
    if (!build || build.done) return;
    if (build.falling) { landBrick(); }
    if (build.placed + (build.falling ? 1 : 0) >= build.bricks.length) return;
    const b = build.bricks[build.placed];
    build.falling = { b, y: -BH, vy: 300 };
  }
  function landBrick() {
    const f = build.falling;
    build.falling = null;
    build.placed++;
    sfx.clack();
    burst(f.b.x + BW / 2, f.b.y + BH, 6, ['#bdbdbd', '#e0e0e0'], 90, 0.4, 3, 200);
    if (build.placed >= build.bricks.length) finishBuild();
  }
  function finishBuild() {
    build.done = true;
    save.lots[build.lot.idx] = build.type; persist();
    addStar();
    burst(W / 2, H / 2, 80, CONFETTI, 400, 1.6, 7, 350);
    showBanner(`${BUILD_TYPES[build.type].name} pronta! 🎉`.replace('Hospital pronta', 'Hospital pronto').replace('Prédio pronta', 'Prédio pronto'));
    after(2.8, () => { build = null; mode = 'build'; renderCity(); showBanner('Toca num terreno 🚧', 2000, false); });
  }
  function updateBuild(dt) {
    if (!build) return;
    if (build.falling) {
      const f = build.falling;
      f.vy += 2600 * dt; f.y += f.vy * dt;
      if (f.y >= f.b.y) landBrick();
    }
    if (build.holding && !build.done) {
      build.holdT -= dt;
      if (build.holdT <= 0) { build.holdT = 0.22; if (!build.falling) dropBrick(); }
    }
  }
  function drawBrick(x, y, color, ch) {
    ctx.fillStyle = shade(color, -0.18); ctx.fillRect(x, y, BW, BH);
    ctx.fillStyle = color; ctx.fillRect(x + 2, y + 2, BW - 4, BH - 6);
    // pinos
    for (let k = 0; k < 2; k++) {
      const sx = x + 10 + k * 32;
      ctx.fillStyle = shade(color, -0.12); ctx.fillRect(sx, y - 7, 12, 7);
      ctx.fillStyle = shade(color, 0.1); ctx.fillRect(sx + 2, y - 7, 6, 5);
    }
    if (ch === 'W') { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(x + 10, y + 7, 10, 14); }
    if (ch === 'D') { ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(x + 48, y + 18, 4, 0, Math.PI * 2); ctx.fill(); }
  }
  function drawBuildScene(t) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#81d4fa'); sky.addColorStop(1, '#e1f5fe');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffeb3b'; ctx.beginPath(); ctx.arc(W - 120, 110, 50, 0, Math.PI * 2); ctx.fill();
    // nuvens
    ctx.fillStyle = '#fff';
    for (const [cx, cy] of [[160, 120], [480, 80]]) {
      const ox = ((t * 12 + cx) % (W + 200)) - 100;
      ctx.beginPath(); ctx.arc(ox, cy, 26, 0, 7); ctx.arc(ox + 30, cy - 10, 32, 0, 7); ctx.arc(ox + 62, cy, 24, 0, 7); ctx.fill();
    }
    // grua
    ctx.strokeStyle = '#fbc02d'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(110, BASE_Y); ctx.lineTo(110, 70); ctx.lineTo(W / 2 + 40, 70); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = '#424242';
    // chão e placa de Lego
    ctx.fillStyle = '#8d6e63'; ctx.fillRect(0, BASE_Y + 22, W, H);
    const plateW = 7 * BW + 40;
    ctx.fillStyle = '#2e7d32'; ctx.fillRect(W / 2 - plateW / 2, BASE_Y, plateW, 22);
    ctx.fillStyle = '#43a047';
    for (let x = W / 2 - plateW / 2 + 6; x < W / 2 + plateW / 2 - 10; x += 32) ctx.fillRect(x, BASE_Y - 6, 12, 6);
    if (!build) return;
    // peças colocadas
    for (let i = 0; i < build.placed; i++) { const b = build.bricks[i]; drawBrick(b.x, b.y, b.color, b.ch); }
    // sombra da próxima peça
    const nextI = build.placed + (build.falling ? 1 : 0);
    const next = build.falling ? build.falling.b : build.bricks[nextI];
    if (next && !build.done) {
      ctx.globalAlpha = 0.25 + 0.15 * Math.sin(t * 6);
      ctx.fillStyle = next.color; ctx.fillRect(next.x, next.y, BW, BH);
      ctx.globalAlpha = 1;
      ctx.setLineDash([6, 5]); ctx.strokeStyle = '#424242'; ctx.strokeRect(next.x, next.y, BW, BH); ctx.setLineDash([]);
    }
    if (build.falling) {
      const f = build.falling;
      ctx.beginPath(); ctx.moveTo(f.b.x + BW / 2, 70); ctx.lineTo(f.b.x + BW / 2, f.y); ctx.stroke();
      drawBrick(f.b.x, f.y, f.b.color, f.b.ch);
    } else if (next && !build.done) {
      // peça à espera no gancho da grua
      const hy = 110 + Math.sin(t * 3) * 6;
      ctx.beginPath(); ctx.moveTo(next.x + BW / 2, 70); ctx.lineTo(next.x + BW / 2, hy); ctx.stroke();
      drawBrick(next.x, hy, next.color, next.ch);
    }
    if (build.done) {
      const s = 1 + Math.sin(t * 5) * 0.08;
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(W - 150, H / 2, 70 * s, 0, 7); ctx.fill();
      emoji(ctx, BUILD_TYPES[build.type].emoji, W - 150, H / 2 + 4, 80 * s);
    }
    // contador de peças
    label(ctx, `🧱 ${build.placed} / ${build.bricks.length}`, 120, H - 30, 26);
  }

  // ---------- Espaço ----------
  let space = null;
  const held = new Set();
  function startSpace() {
    const bg = [];
    for (let i = 0; i < 120; i++) bg.push([Math.random() * W, Math.random() * H, Math.random() * 1.8 + 0.4]);
    space = { x: W / 2, y: H + 80, launch: 1.8, target: null, got: 0, goal: 10, stars: [], bg, done: false, vx: 0, flame: 0 };
    sfx.whoosh();
    showBanner('Apanha as estrelas! ⭐');
  }
  function spawnSpaceStar() {
    space.stars.push({ x: 60 + Math.random() * (W - 120), y: 70 + Math.random() * (H - 330), t: Math.random() * 6 });
  }
  function updateSpace(dt) {
    const s = space; if (!s) return;
    if (s.launch > 0) {
      s.launch -= dt;
      s.y += ((H * 0.55) - s.y) * Math.min(1, dt * 2.2);
      s.flame = 1;
      return;
    }
    while (s.stars.length < 5 && !s.done) spawnSpaceStar();
    let vx = 0, vy = 0;
    const sp = 380;
    if (held.has('left')) vx -= 1; if (held.has('right')) vx += 1;
    if (held.has('up')) vy -= 1; if (held.has('down')) vy += 1;
    if (vx || vy) { const l = Math.hypot(vx, vy); vx = vx / l * sp; vy = vy / l * sp; s.target = null; }
    else if (s.target) {
      const dx = s.target.x - s.x, dy = s.target.y - s.y, d = Math.hypot(dx, dy);
      if (d > 6) { const k = Math.min(sp * 1.3, d * 5); vx = dx / d * k; vy = dy / d * k; }
    }
    s.x = Math.max(30, Math.min(W - 30, s.x + vx * dt));
    s.y = Math.max(40, Math.min(H - 60, s.y + vy * dt));
    s.vx += (vx - s.vx) * Math.min(1, dt * 6);
    s.flame = (vx || vy) ? 1 : 0.4;
    for (const st of s.stars) {
      st.t += dt;
      if (!st.got && Math.hypot(st.x - s.x, st.y - s.y) < 48) {
        st.got = true; s.got++;
        burst(st.x, st.y, 16, ['#fff59d', '#ffeb3b', '#fff'], 200, 0.7, 4, 0);
        tone(880 + s.got * 60, 0.15, 'triangle', 0.18);
        if (s.got >= s.goal && !s.done) {
          s.done = true;
          addStar();
          burst(W / 2, H / 2, 90, CONFETTI, 420, 1.8, 6, 120);
          showBanner('Missão espacial cumprida! 🌍');
          after(3.5, () => { if (mode === 'space') goMenu(); });
        }
      }
    }
    s.stars = s.stars.filter(st => !st.got);
  }
  function drawSpace(t) {
    const s = space; if (!s) return;
    ctx.fillStyle = '#0d1b3e'; ctx.fillRect(0, 0, W, H);
    for (const [x, y, r] of s.bg) {
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 2 + x);
      ctx.fillStyle = '#fff'; ctx.fillRect(x, y, r, r);
    }
    ctx.globalAlpha = 1;
    // Lua
    ctx.fillStyle = '#e0e0e0'; ctx.beginPath(); ctx.arc(W - 110, 100, 46, 0, 7); ctx.fill();
    ctx.fillStyle = '#bdbdbd';
    for (const [x, y, r] of [[-14, -10, 10], [12, 8, 8], [-4, 20, 6], [18, -18, 5]]) { ctx.beginPath(); ctx.arc(W - 110 + x, 100 + y, r, 0, 7); ctx.fill(); }
    // Terra
    const ex = W / 2, ey = H + 230, er = 400;
    ctx.save();
    ctx.shadowColor = '#4fc3f7'; ctx.shadowBlur = 40;
    ctx.fillStyle = '#1e88e5'; ctx.beginPath(); ctx.arc(ex, ey, er, 0, 7); ctx.fill();
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(ex, ey, er, 0, 7); ctx.clip();
    const rot = (t * 18) % 1600;
    const lands = [[0, -330, 120, 50], [260, -300, 90, 70], [520, -350, 150, 40], [800, -310, 110, 60], [1100, -340, 130, 45], [1350, -300, 80, 55]];
    ctx.fillStyle = '#43a047';
    for (const [lx, ly, rx, ry] of lands) {
      for (const off of [0, 1600]) {
        const x = ex - 800 + ((lx + rot + off) % 3200) - 800;
        ctx.beginPath(); ctx.ellipse(x, ey + ly, rx, ry, 0.3, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.ellipse(x + rx * 0.6, ey + ly + ry * 0.7, rx * 0.5, ry * 0.6, -0.4, 0, 7); ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    for (let i = 0; i < 6; i++) {
      const x = ex - 800 + ((i * 300 + rot * 1.4) % 1800) - 100;
      ctx.beginPath(); ctx.ellipse(x, ey - 360 + (i % 3) * 25, 70, 14, 0, 0, 7); ctx.fill();
    }
    ctx.restore();
    // estrelas para apanhar
    for (const st of s.stars) {
      const sc = 1 + Math.sin(st.t * 5) * 0.15;
      emoji(ctx, '⭐', st.x, st.y, 44 * sc);
    }
    // foguetão
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.vx / 1600);
    const fl = 18 + Math.random() * 14 * s.flame + 10 * s.flame;
    ctx.fillStyle = '#ff9800'; ctx.beginPath(); ctx.moveTo(-10, 34); ctx.lineTo(0, 34 + fl); ctx.lineTo(10, 34); ctx.fill();
    ctx.fillStyle = '#ffeb3b'; ctx.beginPath(); ctx.moveTo(-5, 34); ctx.lineTo(0, 34 + fl * 0.6); ctx.lineTo(5, 34); ctx.fill();
    ctx.fillStyle = '#e53935';
    ctx.beginPath(); ctx.moveTo(-16, 10); ctx.lineTo(-28, 38); ctx.lineTo(-14, 32); ctx.fill();
    ctx.beginPath(); ctx.moveTo(16, 10); ctx.lineTo(28, 38); ctx.lineTo(14, 32); ctx.fill();
    ctx.fillStyle = '#fafafa'; rr(ctx, -16, -24, 32, 60, 10); ctx.fill();
    ctx.fillStyle = '#e53935'; ctx.beginPath(); ctx.moveTo(-16, -18); ctx.quadraticCurveTo(0, -62, 16, -18); ctx.fill();
    ctx.fillStyle = '#1565c0'; ctx.beginPath(); ctx.arc(0, -2, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#81d4fa'; ctx.beginPath(); ctx.arc(-2, -4, 5, 0, 7); ctx.fill();
    ctx.restore();
    // contador
    label(ctx, `⭐ ${s.got} / ${s.goal}`, 90, H - 30, 28, '#ffeb3b');
  }

  // ---------- Ciclo principal ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
    // temporizadores
    for (const tm of timers) tm.t -= dt;
    const due = timers.filter(tm => tm.t <= 0); timers = timers.filter(tm => tm.t > 0);
    due.forEach(tm => tm.fn());
    if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) banner.classList.add('hidden'); }

    if (mode === 'police') updatePolice(dt);
    else if (mode === 'fire') updateFire(dt);
    else if (mode === 'buildScene') updateBuild(dt);
    else if (mode === 'space') updateSpace(dt);
    updateParts(dt);
    for (const m of markers) m.t -= dt * 1.5;
    markers = markers.filter(m => m.t > 0);

    draw();
    requestAnimationFrame(frame);
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = mode === 'space' ? '#0d1b3e' : mode === 'buildScene' ? '#8d6e63' : '#33691e';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    if (mode === 'menu') return;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    if (mode === 'buildScene') drawBuildScene(time);
    else if (mode === 'space') drawSpace(time);
    else {
      ctx.drawImage(cityCache, 0, 0, W, H);
      if (mode === 'build') {
        // terrenos vazios a piscar para mostrar onde se pode construir
        for (const lot of LOTS) {
          if (lotType(lot.idx) !== 'vazio') continue;
          ctx.globalAlpha = 0.25 + 0.25 * Math.sin(time * 4);
          ctx.fillStyle = '#fff59d'; ctx.fillRect(lot.tx * T + 8, lot.ty * T + 8, 3 * T - 16, 3 * T - 16);
          ctx.globalAlpha = 1;
        }
      }
      for (const f of fires) drawFire(f.lot, Math.max(0.15, f.amt), time);
      for (const m of markers) {
        ctx.strokeStyle = `rgba(255,235,59,${m.t})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(m.x, m.y, 26 * (1.4 - m.t * 0.4), 0, 7); ctx.stroke();
      }
      if (robber) drawVehicle(robber, time);
      if (player) drawVehicle(player, time);
    }
    drawParts();
    ctx.restore();
  }

  // ---------- Controlo: toque, rato e teclado ----------
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio();
    const p = toLogical(e);
    if (mode === 'buildScene') { if (build) { build.holding = true; build.holdT = 0.35; } dropBrick(); }
    else if (mode === 'space') { if (space) space.target = p; canvas.setPointerCapture(e.pointerId); }
    else if (mode !== 'menu') cityTap(p);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (mode === 'space' && space && space.target) space.target = toLogical(e);
  });
  const endPointer = () => { if (build) build.holding = false; };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', endPointer);

  const KEYMAP = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right',
    W: 'up', S: 'down', A: 'left', D: 'right' };
  function pressDir(name) {
    held.add(name);
    if (player) setWant(player, DIRS[name]);
  }
  addEventListener('keydown', (e) => {
    audio();
    if (e.key === 'Escape') { if (!picker.classList.contains('hidden')) picker.classList.add('hidden'); else if (mode !== 'menu') goMenu(); return; }
    if (mode === 'buildScene' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); dropBrick(); return; }
    const d = KEYMAP[e.key];
    if (d) { e.preventDefault(); pressDir(d); }
  });
  addEventListener('keyup', (e) => { const d = KEYMAP[e.key]; if (d) held.delete(d); });

  pad.querySelectorAll('button').forEach((b) => {
    const name = b.dataset.dir;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); audio(); b.classList.add('on'); pressDir(name); });
    const up = () => { b.classList.remove('on'); held.delete(name); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  });

  document.querySelectorAll('.mode').forEach((b) => {
    b.addEventListener('click', () => { audio(); sfx.tap(); startMode(b.dataset.mode); });
  });
  picker.querySelectorAll('[data-type]').forEach((b) => {
    b.addEventListener('click', () => { sfx.pop(); say(BUILD_TYPES[b.dataset.type].name); startBuild(b.dataset.type); });
  });
  $('pickerClose').addEventListener('click', () => picker.classList.add('hidden'));
  $('btnHome').addEventListener('click', goMenu);
  $('btnSound').addEventListener('click', () => {
    soundOn = !soundOn;
    $('btnSound').textContent = soundOn ? '🔊' : '🔇';
    if (!soundOn && 'speechSynthesis' in window) speechSynthesis.cancel();
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // usado só nos testes automáticos
  window.__cidade = { get robber() { return robber; }, get mode() { return mode; } };

  updateStars();
  requestAnimationFrame(frame);
})();
