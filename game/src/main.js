// Pocket Garden — an original Canvas 2D gardening game.
// Plant seeds, water them, squash bugs, harvest for coins. Seven days, then a score.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- constants
const DAY_LEN = 75;              // seconds per day
const FINAL_DAY = 7;
const SEEDS = {
  sprout:  { name: 'Sprout Veg', emoji: '🥬', cost: 5,  sell: 12, grow: 1.6, color: '#66bb6a', petal: '#a5d6a7' },
  flower:  { name: 'Flower',     emoji: '🌸', cost: 12, sell: 30, grow: 1.0, color: '#ec407a', petal: '#f48fb1' },
  pumpkin: { name: 'Pumpkin',    emoji: '🎃', cost: 25, sell: 60, grow: 0.62, color: '#fb8c00', petal: '#ffb74d' },
};
const WATER_MAX = 6;
const WATER_BOOST = 20;          // growth points per watering
const PASSIVE_GROWTH = 0.55;     // growth points per second
const BUG_TTL = 14;              // seconds before a bug withers its crop

// ---------------------------------------------------------------- state
function freshState() {
  return {
    screen: 'title',             // title | playing | dayEnd | score
    day: 1,
    coins: 60,
    seeds: { sprout: 3, flower: 2, pumpkin: 1 },
    selected: 'sprout',
    water: WATER_MAX,
    waterTimer: 0,
    dayTime: 0,
    totalHarvests: 0,
    dayHarvests: 0,
    dayCoins: 0,
    endless: false,
    muted: false,
    plots: Array.from({ length: 12 }, () => ({ crop: null })), // crop: {type, growth, withered}
    bugs: [],                    // {plot, x, y, ttl, phase}
    particles: [],               // {x, y, vx, vy, life, max, color, size, shape}
    bugTimer: 16 + Math.random() * 10,
    toastTimer: 0,
    time: 0,
  };
}
let S = freshState();

// Screenshot scenes (?shot=start|play|end) freeze the day clock so the frame is stable.
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const FROZEN = !!SHOT;

// ---------------------------------------------------------------- audio (Web Audio, synthesized only)
let AC = null;
function audio() {
  if (S.muted) return null;
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') void AC.resume();
    return AC;
  } catch { return null; }
}
function tone(freq, dur, type, vol, when = 0, slide = 0) {
  const ac = audio();
  if (!ac) return;
  const t0 = ac.currentTime + when;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ac.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}
const sfx = {
  plant:   () => { tone(300, 0.12, 'triangle', 0.14, 0, 180); },
  water:   () => { tone(900, 0.25, 'sine', 0.08, 0, -500); tone(1400, 0.18, 'sine', 0.05, 0.05, -700); },
  harvest: () => { tone(660, 0.12, 'sine', 0.14); tone(880, 0.14, 'sine', 0.14, 0.09); tone(1320, 0.2, 'sine', 0.1, 0.18); },
  squash:  () => { tone(220, 0.1, 'square', 0.1, 0, -140); },
  error:   () => { tone(160, 0.15, 'sawtooth', 0.06); },
  buy:     () => { tone(520, 0.1, 'triangle', 0.12); tone(780, 0.12, 'triangle', 0.12, 0.08); },
  dayEnd:  () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'sine', 0.11, i * 0.13)); },
  wither:  () => { tone(320, 0.4, 'sawtooth', 0.05, 0, -220); },
};

// ---------------------------------------------------------------- layout
let W = 0, H = 0, DPR = 1;
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(320, r.width);
  H = Math.max(240, r.height);
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// 4 x 3 grid of plots, centred on the grass.
function plotRect(i) {
  const cols = 4, rows = 3;
  const gapX = 26, gapY = 22;
  const top = H * 0.20;
  const availW = Math.min(W * 0.92, 1080);
  const availH = H - top - 30;
  const pw = Math.min((availW - gapX * (cols - 1)) / cols, (availH - gapY * (rows - 1)) / rows * 1.35);
  const ph = pw * 0.74;
  const gridW = pw * cols + gapX * (cols - 1);
  const gridH = ph * rows + gapY * (rows - 1);
  const x0 = (W - gridW) / 2 + (i % cols) * (pw + gapX);
  const y0 = top + (H - top - gridH) / 2 + Math.floor(i / cols) * (ph + gapY);
  return { x: x0, y: y0, w: pw, h: ph, cx: x0 + pw / 2, cy: y0 + ph / 2 };
}

// ---------------------------------------------------------------- helpers
function stageOf(growth) {
  if (growth >= 85) return 'mature';
  if (growth >= 55) return 'stem';
  if (growth >= 25) return 'sprout';
  return 'seed';
}
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.style.opacity = '1';
  S.toastTimer = 2.2;
  $('status').textContent = msg;
}
function burst(x, y, color, n, shape) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 130;
    S.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70,
      life: 0, max: 0.6 + Math.random() * 0.5,
      color, size: 3 + Math.random() * 5, shape: shape || 'dot',
    });
  }
}
function updateHUD() {
  $('hud-day').textContent = S.endless ? `${S.day} ∞` : String(S.day);
  $('hud-coins').textContent = String(S.coins);
  $('hud-harvest').textContent = String(S.totalHarvests);
  $('hud-water').textContent = `${Math.floor(S.water)}/${WATER_MAX}`;
  $('have-sprout').textContent = String(S.seeds.sprout);
  $('have-flower').textContent = String(S.seeds.flower);
  $('have-pumpkin').textContent = String(S.seeds.pumpkin);
  for (const k of Object.keys(SEEDS)) {
    $(`card-${k}`).classList.toggle('selected', S.selected === k);
    const buy = document.querySelector(`[data-buy="${k}"]`);
    if (buy) buy.disabled = S.coins < SEEDS[k].cost;
  }
  $('hint-selected').textContent = `Selected: ${SEEDS[S.selected].emoji} ${SEEDS[S.selected].name}`;
  const frac = Math.min(1, S.dayTime / DAY_LEN);
  $('day-fill').style.width = `${frac * 100}%`;
  const sun = $('hud-sun');
  sun.style.left = `${4 + frac * 92}%`;
  sun.textContent = frac > 0.85 ? '🌙' : '☀️';
  $('hud-clock').textContent = frac < 0.33 ? '🌅 morning' : frac < 0.66 ? '☀️ midday' : frac < 0.85 ? '🌇 evening' : '🌙 night';
}

// ---------------------------------------------------------------- actions
function selectSeed(kind) {
  S.selected = kind;
  updateHUD();
}
function buySeed(kind) {
  const def = SEEDS[kind];
  if (S.coins < def.cost) { toast(`Not enough coins for ${def.name} (need ${def.cost})`); sfx.error(); return; }
  S.coins -= def.cost;
  S.seeds[kind] += 1;
  sfx.buy();
  toast(`Bought 1 ${def.name} seed`);
  updateHUD();
}
function plantAt(i) {
  const p = S.plots[i];
  if (p.crop) return false;
  if (S.seeds[S.selected] <= 0) { toast(`No ${SEEDS[S.selected].name} seeds — buy more below`); sfx.error(); return false; }
  S.seeds[S.selected] -= 1;
  p.crop = { type: S.selected, growth: 0, withered: false };
  const r = plotRect(i);
  burst(r.cx, r.cy, '#8d6e63', 8, 'dot');
  sfx.plant();
  toast(`Planted ${SEEDS[S.selected].emoji} ${SEEDS[S.selected].name}`);
  updateHUD();
  return true;
}
function waterAt(i) {
  const p = S.plots[i];
  if (!p.crop || p.crop.withered) return false;
  if (S.water < 1) { toast('Watering can is empty — it refills on its own'); sfx.error(); return false; }
  if (p.crop.growth >= 100) return false;
  S.water -= 1;
  p.crop.growth = Math.min(100, p.crop.growth + WATER_BOOST * SEEDS[p.crop.type].grow);
  const r = plotRect(i);
  for (let j = 0; j < 10; j++) {
    S.particles.push({
      x: r.cx + (Math.random() - 0.5) * r.w * 0.7, y: r.y - 6,
      vx: (Math.random() - 0.5) * 30, vy: 120 + Math.random() * 80,
      life: 0, max: 0.5, color: '#4fc3f7', size: 3 + Math.random() * 3, shape: 'drop',
    });
  }
  sfx.water();
  updateHUD();
  return true;
}
function harvestAt(i) {
  const p = S.plots[i];
  if (!p.crop || p.crop.withered || p.crop.growth < 85) return false;
  const def = SEEDS[p.crop.type];
  S.coins += def.sell;
  S.dayCoins += def.sell;
  S.totalHarvests += 1;
  S.dayHarvests += 1;
  const r = plotRect(i);
  burst(r.cx, r.cy - 20, '#ffd54f', 16, 'star');
  burst(r.cx, r.cy - 20, def.color, 8, 'dot');
  p.crop = null;
  sfx.harvest();
  toast(`Harvested ${def.emoji} ${def.name} — +${def.sell} coins!`);
  updateHUD();
  return true;
}
function clearWithered(i) {
  const p = S.plots[i];
  if (!p.crop || !p.crop.withered) return false;
  p.crop = null;
  toast('Cleared the withered crop — the plot is ready again');
  updateHUD();
  return true;
}
function squashBug(bug) {
  const idx = S.bugs.indexOf(bug);
  if (idx < 0) return false;
  S.bugs.splice(idx, 1);
  burst(bug.x, bug.y, '#7cb342', 10, 'dot');
  sfx.squash();
  toast('Squashed the bug! 🐛💥');
  return true;
}
function spawnBug() {
  const candidates = S.plots.map((p, i) => ({ p, i })).filter(({ p }) => p.crop && !p.crop.withered);
  if (!candidates.length) return;
  const { i } = candidates[Math.floor(Math.random() * candidates.length)];
  if (S.bugs.some((b) => b.plot === i)) return;
  const r = plotRect(i);
  S.bugs.push({ plot: i, x: r.cx + (Math.random() - 0.5) * r.w * 0.4, y: r.cy - 10, ttl: BUG_TTL, phase: Math.random() * 6 });
}

// ---------------------------------------------------------------- day flow
function endDay() {
  S.screen = 'dayEnd';
  sfx.dayEnd();
  const growing = S.plots.filter((p) => p.crop && !p.crop.withered).length;
  if (S.day >= FINAL_DAY && !S.endless) {
    // Week complete: show the final score instead of a plain day summary.
    S.screen = 'score';
    const total = S.coins + S.totalHarvests * 10;
    $('score-coins').textContent = String(S.coins);
    $('score-harvest').textContent = String(S.totalHarvests);
    $('score-total').textContent = String(total);
    $('ov-score').classList.remove('hidden');
    $('ov-day').classList.add('hidden');
  } else {
    $('day-title').textContent = `🌙 Day ${S.day} complete!`;
    $('day-harvest').textContent = String(S.dayHarvests);
    $('day-coins').textContent = String(S.dayCoins);
    $('day-growing').textContent = String(growing);
    $('day-note').textContent = growing > 0
      ? 'Your crops keep growing overnight — a new day is coming.'
      : 'Nothing is growing yet — plant some seeds tomorrow!';
    $('btn-next').textContent = `☀️ Start Day ${S.day + 1}`;
    $('ov-day').classList.remove('hidden');
    $('ov-score').classList.add('hidden');
  }
  updateHUD();
}
function nextDay() {
  S.day += 1;
  S.dayTime = 0;
  S.dayHarvests = 0;
  S.dayCoins = 0;
  S.screen = 'playing';
  S.bugs = [];
  S.bugTimer = 16 + Math.random() * 10;
  $('ov-day').classList.add('hidden');
  $('ov-score').classList.add('hidden');
  toast(`☀️ Day ${S.day} — the sun is up, time to garden!`);
  updateHUD();
}
function startGame() {
  S.screen = 'playing';
  $('ov-title').classList.add('hidden');
  audio(); // unlock audio on the user gesture
  toast('Click an empty plot to plant your first seed!');
  updateHUD();
}
function resetGame() {
  const muted = S.muted;
  S = freshState();
  S.muted = muted;
  $('ov-score').classList.add('hidden');
  $('ov-day').classList.add('hidden');
  $('ov-title').classList.remove('hidden');
  $('btn-sound').textContent = muted ? '🔇 Sound off' : '🔊 Sound on';
  updateHUD();
}

// ---------------------------------------------------------------- input
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
canvas.addEventListener('pointerdown', (e) => {
  if (S.screen !== 'playing') return;
  const { x, y } = canvasPos(e);
  // Bugs first: they are small and sit on crops.
  for (const b of [...S.bugs]) {
    if (Math.hypot(x - b.x, y - b.y) < 30) { squashBug(b); return; }
  }
  for (let i = 0; i < 12; i++) {
    const r = plotRect(i);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      const p = S.plots[i];
      if (!p.crop) plantAt(i);
      else if (p.crop.withered) clearWithered(i);
      else if (p.crop.growth >= 85) harvestAt(i);
      else waterAt(i);
      return;
    }
  }
});
document.querySelectorAll('.seed-card').forEach((card) => {
  card.addEventListener('click', (e) => {
    const buy = e.target.closest('[data-buy]');
    if (buy) { e.stopPropagation(); buySeed(buy.dataset.buy); return; }
    selectSeed(card.dataset.seed);
  });
});
window.addEventListener('keydown', (e) => {
  if (e.key === '1') selectSeed('sprout');
  if (e.key === '2') selectSeed('flower');
  if (e.key === '3') selectSeed('pumpkin');
  if (e.key === 'Enter' && S.screen === 'title') startGame();
});
$('btn-start').addEventListener('click', startGame);
$('btn-next').addEventListener('click', nextDay);
$('btn-endless').addEventListener('click', () => {
  S.endless = true;
  nextDay();
  toast('🌿 Endless mode — keep growing, no more deadlines!');
});
$('btn-again').addEventListener('click', resetGame);
$('btn-sound').addEventListener('click', () => {
  S.muted = !S.muted;
  $('btn-sound').textContent = S.muted ? '🔇 Sound off' : '🔊 Sound on';
});

// ---------------------------------------------------------------- update
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  S.time += dt;
  if (S.screen === 'playing' && !FROZEN) {
    S.dayTime += dt;
    // Passive growth (slow; watering is the fast lane).
    for (const p of S.plots) {
      if (p.crop && !p.crop.withered && p.crop.growth < 100) {
        p.crop.growth = Math.min(100, p.crop.growth + PASSIVE_GROWTH * SEEDS[p.crop.type].grow * dt);
      }
    }
    // Watering can refills over time.
    if (S.water < WATER_MAX) {
      S.waterTimer += dt;
      if (S.waterTimer >= 5) { S.waterTimer = 0; S.water += 1; updateHUD(); }
    }
    // Bugs arrive from time to time.
    S.bugTimer -= dt;
    if (S.bugTimer <= 0) {
      spawnBug();
      S.bugTimer = 18 + Math.random() * 16;
    }
    for (const b of [...S.bugs]) {
      b.ttl -= dt;
      b.phase += dt * 6;
      b.x += Math.sin(b.phase) * 14 * dt;
      if (b.ttl <= 0) {
        S.bugs.splice(S.bugs.indexOf(b), 1);
        const p = S.plots[b.plot];
        if (p.crop && !p.crop.withered) {
          p.crop.withered = true;
          sfx.wither();
          toast('🐛 A bug ruined a crop — click the plot to clear it');
        }
      }
    }
    if (S.dayTime >= DAY_LEN) endDay();
  }
  // Particles always animate.
  for (const pt of [...S.particles]) {
    pt.life += dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 160 * dt;
    if (pt.life >= pt.max) S.particles.splice(S.particles.indexOf(pt), 1);
  }
  if (S.toastTimer > 0) {
    S.toastTimer -= dt;
    if (S.toastTimer <= 0) $('toast').style.opacity = '0';
  }
  draw();
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- drawing
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawSky(t) {
  // t: 0..1 through the day. Sky warms toward dusk, darkens at night.
  const stops = t < 0.6
    ? ['#8ec9ee', '#cfeefb']           // morning / midday blue
    : t < 0.85
      ? ['#f7b267', '#ffe3b3']         // golden evening
      : ['#2c3e6b', '#4a5a8a'];        // night
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, stops[0]);
  g.addColorStop(1, stops[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H * 0.62);
  // Sun / moon arc.
  const sx = W * (0.12 + 0.76 * Math.min(1, t));
  const sy = H * 0.16 - Math.sin(Math.min(1, t) * Math.PI) * H * 0.07;
  ctx.save();
  ctx.fillStyle = t >= 0.85 ? '#f4f1de' : '#ffd54f';
  ctx.shadowColor = t >= 0.85 ? '#fffde7' : '#ffeb3b';
  ctx.shadowBlur = 34;
  ctx.beginPath();
  ctx.arc(sx, sy, t >= 0.85 ? 26 : 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (t >= 0.85) {
    ctx.fillStyle = '#d8d3b8';
    ctx.beginPath(); ctx.arc(sx - 8, sy - 4, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(sx + 9, sy + 7, 4, 0, Math.PI * 2); ctx.fill();
  }
  // Drifting clouds.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 3; i++) {
    const cx = ((S.time * (6 + i * 3) + i * W * 0.37) % (W + 260)) - 130;
    const cy = 46 + i * 42;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 62, 20, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 38, cy + 6, 44, 16, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 40, cy + 8, 38, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
function drawGround() {
  const g = ctx.createLinearGradient(0, H * 0.18, 0, H);
  g.addColorStop(0, '#7ec850');
  g.addColorStop(1, '#5da83c');
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.18, W, H * 0.82);
  // Grass tufts and tiny wildflowers, deterministic positions.
  for (let i = 0; i < 46; i++) {
    const x = ((i * 173.3) % W);
    const y = H * 0.22 + ((i * 97.7) % (H * 0.74));
    const onPlot = [...Array(12)].some((_, k) => {
      const r = plotRect(k);
      return x > r.x - 8 && x < r.x + r.w + 8 && y > r.y - 8 && y < r.y + r.h + 8;
    });
    if (onPlot) continue;
    ctx.strokeStyle = 'rgba(46,125,50,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x - 4, y - 9);
    ctx.moveTo(x, y); ctx.lineTo(x, y - 11);
    ctx.moveTo(x, y); ctx.lineTo(x + 4, y - 9);
    ctx.stroke();
    if (i % 7 === 0) {
      ctx.fillStyle = ['#fff176', '#f48fb1', '#ffffff'][i % 3];
      ctx.beginPath(); ctx.arc(x, y - 12, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}
function drawCrop(r, crop) {
  const { cx, cy } = r;
  const def = SEEDS[crop.type];
  const stage = stageOf(crop.growth);
  if (crop.withered) {
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 16); ctx.quadraticCurveTo(cx - 14, cy - 6, cx - 22, cy - 22);
    ctx.moveTo(cx, cy + 16); ctx.quadraticCurveTo(cx + 12, cy - 2, cx + 20, cy - 14);
    ctx.stroke();
    ctx.fillStyle = '#a1887f';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('withered — click to clear', cx, cy + 34);
    return;
  }
  const glow = stage === 'mature';
  ctx.save();
  if (glow) {
    const pulse = 0.55 + 0.35 * Math.sin(S.time * 4);
    ctx.shadowColor = '#ffd54f';
    ctx.shadowBlur = 26 * pulse;
    ctx.strokeStyle = `rgba(255,213,79,${0.5 + 0.4 * pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy - 8, 44 + 4 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (stage === 'seed') {
    ctx.fillStyle = '#5d4037';
    ctx.beginPath(); ctx.arc(cx - 7, cy + 8, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 6, cy + 10, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy + 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(cx, cy + 14, 22, 5, 0, 0, Math.PI * 2); ctx.fill();
  } else if (stage === 'sprout') {
    ctx.strokeStyle = '#388e3c';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(cx, cy + 14); ctx.lineTo(cx, cy - 6); ctx.stroke();
    ctx.fillStyle = '#66bb6a';
    ctx.beginPath(); ctx.ellipse(cx - 10, cy - 4, 12, 6, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 10, cy - 4, 12, 6, 0.5, 0, Math.PI * 2); ctx.fill();
  } else if (stage === 'stem') {
    const h = 14 + (crop.growth - 55) / 30 * 26;
    ctx.strokeStyle = '#2e7d32';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(cx, cy + 14); ctx.lineTo(cx, cy + 14 - h); ctx.stroke();
    ctx.fillStyle = '#43a047';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * 13, cy + 2 - h * 0.45, 13, 6, s * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Bud forming on top.
    ctx.fillStyle = def.petal;
    ctx.beginPath(); ctx.arc(cx, cy + 12 - h, 7, 0, Math.PI * 2); ctx.fill();
  } else {
    // Mature plant, drawn per crop type.
    const h = 46;
    ctx.strokeStyle = '#2e7d32';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(cx, cy + 14); ctx.lineTo(cx, cy + 14 - h); ctx.stroke();
    ctx.fillStyle = '#43a047';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * 15, cy - 6, 15, 7, s * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    if (crop.type === 'sprout') {
      ctx.fillStyle = '#81c784';
      for (const [dx, dy, rr2] of [[-12, -38, 12], [10, -42, 13], [0, -50, 12]]) {
        ctx.beginPath(); ctx.ellipse(cx + dx, cy + dy, rr2, rr2 * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#c8e6c9';
      ctx.beginPath(); ctx.arc(cx + 2, cy - 44, 4, 0, Math.PI * 2); ctx.fill();
    } else if (crop.type === 'flower') {
      ctx.fillStyle = def.color;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * 13, cy - 34 + Math.sin(a) * 13, 9, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath(); ctx.arc(cx, cy - 34, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8f00';
      ctx.beginPath(); ctx.arc(cx, cy - 34, 4, 0, Math.PI * 2); ctx.fill();
    } else {
      // Pumpkin: big orange fruit on the soil.
      ctx.fillStyle = '#ef6c00';
      ctx.beginPath(); ctx.ellipse(cx, cy + 4, 26, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fb8c00';
      ctx.beginPath(); ctx.ellipse(cx, cy + 2, 20, 15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e65100';
      ctx.lineWidth = 2;
      for (const dx of [-9, 0, 9]) {
        ctx.beginPath(); ctx.moveTo(cx + dx, cy - 12); ctx.quadraticCurveTo(cx + dx, cy + 4, cx + dx, cy + 20); ctx.stroke();
      }
      ctx.strokeStyle = '#2e7d32';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx, cy - 12); ctx.quadraticCurveTo(cx + 6, cy - 24, cx + 12, cy - 26); ctx.stroke();
    }
  }
  ctx.restore();
  // Growth bar under young crops.
  if (stage !== 'mature' && !crop.withered) {
    const bw = 64, bx = cx - bw / 2, by = cy + 26;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rr(bx, by, bw, 7, 3.5); ctx.fill();
    ctx.fillStyle = stage === 'seed' ? '#bcaaa4' : '#8bc34a';
    rr(bx, by, bw * (crop.growth / 100), 7, 3.5); ctx.fill();
  } else if (glow) {
    ctx.fillStyle = '#fff8e1';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦ READY — click to harvest ✦', cx, cy + 38);
  }
}
function drawBug(b) {
  ctx.save();
  ctx.translate(b.x, b.y + Math.sin(b.phase) * 2);
  ctx.rotate(Math.sin(b.phase * 0.5) * 0.15);
  // Legs.
  ctx.strokeStyle = '#3e2723';
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    for (const k of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 6, k * 5);
      ctx.lineTo(s * 14, k * 8 + 4);
      ctx.stroke();
    }
  }
  // Body.
  ctx.fillStyle = '#4e342e';
  ctx.beginPath(); ctx.ellipse(0, 0, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6d4c41';
  ctx.beginPath(); ctx.ellipse(-4, -2, 7, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff5252';
  ctx.beginPath(); ctx.arc(3, -4, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(3, 4, 2.5, 0, Math.PI * 2); ctx.fill();
  // Antennae.
  ctx.strokeStyle = '#3e2723';
  ctx.beginPath(); ctx.moveTo(-12, -3); ctx.lineTo(-19, -8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, 3); ctx.lineTo(-19, 8); ctx.stroke();
  ctx.restore();
  // Warning ring + countdown.
  ctx.strokeStyle = 'rgba(255,82,82,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(b.x, b.y, 24 + Math.sin(S.time * 6) * 2, 0, Math.PI * 2); ctx.stroke();
}
function drawParticles() {
  for (const p of S.particles) {
    const a = 1 - p.life / p.max;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = p.color;
    if (p.shape === 'star') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.life * 6);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    } else if (p.shape === 'drop') {
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.size / 2, p.size, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}
function draw() {
  const t = Math.min(1, S.dayTime / DAY_LEN);
  drawSky(t);
  drawGround();
  // Plots.
  for (let i = 0; i < 12; i++) {
    const r = plotRect(i);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#6d4c41';
    rr(r.x, r.y, r.w, r.h, 14); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#8d6e63';
    rr(r.x + 5, r.y + 5, r.w - 10, r.h - 10, 11); ctx.fill();
    // Soil furrows.
    ctx.strokeStyle = 'rgba(0,0,0,0.15)';
    ctx.lineWidth = 2;
    for (let k = 1; k <= 2; k++) {
      ctx.beginPath();
      ctx.moveTo(r.x + 10, r.y + (r.h / 3) * k);
      ctx.lineTo(r.x + r.w - 10, r.y + (r.h / 3) * k);
      ctx.stroke();
    }
    const p = S.plots[i];
    if (p.crop) drawCrop(r, p.crop);
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('+', r.cx, r.cy + 9);
    }
  }
  // Bugs on top of crops.
  for (const b of S.bugs) drawBug(b);
  drawParticles();
  // Night veil once the day is nearly over.
  if (t > 0.85 && S.screen === 'playing') {
    ctx.fillStyle = `rgba(20,24,64,${(t - 0.85) / 0.15 * 0.25})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------------------------------------------------------------- screenshot scenes + debug API
function applyShotScene() {
  if (SHOT === 'start') {
    // Fresh garden behind the title panel: two young sprouts for charm.
    S.plots[1].crop = { type: 'sprout', growth: 32, withered: false };
    S.plots[6].crop = { type: 'flower', growth: 12, withered: false };
  } else if (SHOT === 'play') {
    S.screen = 'playing';
    $('ov-title').classList.add('hidden');
    S.day = 3;
    S.coins = 128;
    S.totalHarvests = 9;
    S.dayTime = 34; // midday sun
    const plan = [
      ['sprout', 8], ['flower', 30], ['pumpkin', 62], ['sprout', 100],
      ['flower', 100], ['pumpkin', 18], ['sprout', 48], ['flower', 78],
      ['pumpkin', 100], ['sprout', 22], null, ['flower', 58],
    ];
    plan.forEach((spec, i) => {
      if (!spec) return;
      S.plots[i].crop = { type: spec[0], growth: spec[1], withered: false };
    });
    S.seeds = { sprout: 2, flower: 3, pumpkin: 1 };
    S.water = 4;
    const r = plotRect(4);
    S.bugs.push({ plot: 4, x: r.cx + 12, y: r.cy - 12, ttl: 12, phase: 1 });
  } else if (SHOT === 'end') {
    S.screen = 'score';
    S.day = 7;
    S.coins = 342;
    S.totalHarvests = 27;
    S.dayTime = 74;
    S.plots.forEach((p, i) => {
      const types = ['sprout', 'flower', 'pumpkin'];
      p.crop = { type: types[i % 3], growth: 100, withered: false };
    });
    const total = S.coins + S.totalHarvests * 10;
    $('score-coins').textContent = String(S.coins);
    $('score-harvest').textContent = String(S.totalHarvests);
    $('score-total').textContent = String(total);
    $('ov-title').classList.add('hidden');
    $('ov-score').classList.remove('hidden');
  }
  updateHUD();
}

window.POCKETGARDEN = {
  state: () => S,
  start: startGame,
  plantAt, waterAt, harvestAt, buySeed, selectSeed,
  setDayTime: (v) => { S.dayTime = v; updateHUD(); },
  endDay,
  nextDay,
  plotRect,
};

// ---------------------------------------------------------------- boot
applyShotScene();
updateHUD();
requestAnimationFrame(tick);
