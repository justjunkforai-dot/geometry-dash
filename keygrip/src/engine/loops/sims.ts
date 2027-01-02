import { dice, shade, Walk, type Ctx, type Tone } from './tone.ts';

const TAU = Math.PI * 2;
const ball = (g: Ctx, x: number, y: number, r: number, tone: Tone, turn: number, light = 60) => {
  const f = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r); f.addColorStop(0, shade(tone, turn, 96)); f.addColorStop(0.35, shade(tone, turn, light + 8)); f.addColorStop(1, shade(tone, turn, light - 26)); g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
};
const floor = (g: Ctx, w: number, h: number, tone: Tone) => { const f = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.5, Math.hypot(w, h) * 0.6); f.addColorStop(0, shade(tone, 200, 13, 1, 26)); f.addColorStop(1, shade(tone, 200, 5, 1, 26)); g.fillStyle = f; g.fillRect(0, 0, w, h); };

/* ---- A ball looks for the way out of turning rings ---- */

const RINGS = 9, OUTER = 1, INNER = 0.3, BALL = 0.045, PULL = 1.5;
interface Shard { at: number; ring: number; turn: number; x: number; y: number }
interface Cage { x: number; y: number; vx: number; vy: number; left: number; round: number; since: number; trail: number[]; hits: { at: number; a: number; ring: number }[]; broken: Shard[]; stuck: number }
const radius = (i: number) => INNER + ((OUTER - INNER) * i) / (RINGS - 1);
/** Where the gap of a ring is. Every ring turns at its own pace, and neighbours turn against each other. */
const gapAt = (i: number, round: number, t: number) => { const r = dice(round * 31 + i + 5), a = r() * TAU, v = 0.55 + r() * 0.65; return a + (i % 2 ? -1 : 1) * v * t; };
const gapHalf = (i: number) => 0.155 / radius(i) + 0.06;
const fresh = (round: number, t: number): Cage => { const r = dice(round + 77), a = r() * TAU; return { x: 0, y: 0, vx: Math.cos(a) * 1.1, vy: Math.sin(a) * 1.1, left: 0, round, since: t, trail: [], hits: [], broken: [], stuck: 0 }; };
function moveCage(s: Cage, dt: number, n: number) {
  const t = n * dt; s.vy += PULL * dt; s.x += s.vx * dt; s.y += s.vy * dt;
  if (n % 3 === 0) { s.trail.push(s.x, s.y); if (s.trail.length > 64) s.trail.splice(0, 2); }
  const d = Math.hypot(s.x, s.y);
  if (s.left < RINGS) {
    const R = radius(s.left), a = Math.atan2(s.y, s.x), off = Math.abs(((a - gapAt(s.left, s.round, t)) % TAU + TAU * 1.5) % TAU - Math.PI);
    if (d + BALL >= R) {
      if (off < gapHalf(s.left) - BALL / R) { if (d > R) { s.broken.push({ at: t, ring: s.left, turn: gapAt(s.left, s.round, t), x: s.x, y: s.y }); if (s.broken.length > 6) s.broken.shift(); s.left++; s.stuck = t; } }
      else {
        const nx = s.x / d, ny = s.y / d, out = s.vx * nx + s.vy * ny;
        if (out > 0) {
          s.vx -= 2 * out * nx; s.vy -= 2 * out * ny;
          // A little spin on every bounce, and never so slow that it falls asleep or so fast that it cannot be followed.
          const kick = (dice(n)() - 0.5) * 0.5, c = Math.cos(kick), k = Math.sin(kick), vx = s.vx * c - s.vy * k, vy = s.vx * k + s.vy * c, v = Math.hypot(vx, vy), want = Math.max(1.25 + s.left * 0.07, Math.min(2.5, v)); s.vx = (vx / v) * want; s.vy = (vy / v) * want;
          s.hits.push({ at: t, a, ring: s.left }); if (s.hits.length > 8) s.hits.shift();
        }
        s.x = nx * (R - BALL - 1e-4); s.y = ny * (R - BALL - 1e-4);
      }
    }
  } else if (d > 1.9) { const broken = s.broken, round = s.round + 1; Object.assign(s, fresh(round, t), { broken }); }
}
const cage = new Walk<Cage>(() => fresh(1, 0), moveCage);
export function drawRings(g: Ctx, t: number, w: number, h: number, tone: Tone) {
  const s = cage.at(t), k = Math.min(w, h) * 0.485; floor(g, w, h, tone); g.save(); g.translate(w / 2, h / 2); g.scale(k, k); g.lineCap = 'round';
  const grow = Math.min(1, (t - s.since) / 0.5), hue = (i: number) => (i / RINGS) * 130 - 40;
  for (let i = s.left; i < RINGS; i++) {
    const rest = Math.min(1, Math.max(0, grow * 1.8 - (i / RINGS) * 0.8)), R = radius(i) * (1 + (1 - rest) * 0.3), a = gapAt(i, s.round, t), half = gapHalf(i); if (rest <= 0) continue;
    g.strokeStyle = shade(tone, hue(i), 62, rest); g.lineWidth = 0.02; g.beginPath(); g.arc(0, 0, R, a + half, a + TAU - half); g.stroke();
    for (const b of s.hits) if (b.ring === i) { const age = t - b.at; if (age < 0.45) { g.strokeStyle = shade(tone, hue(i), 92, 1 - age / 0.45); g.lineWidth = 0.03; const wide = 0.1 + age * 1.6; for (const [p, q] of [[b.a - wide, b.a + wide]]) { g.beginPath(); g.arc(0, 0, R, Math.max(p, b.a - half * 3 - wide), q); g.stroke(); } } }
  }
  for (const b of s.broken) {
    const age = t - b.at; if (age > 1.3 || age < 0) continue; const R = radius(b.ring), half = gapHalf(b.ring), n = Math.round(14 + R * 30), r = dice(b.ring * 97 + Math.round(b.at * 100)); g.lineWidth = 0.02;
    for (let i = 0; i < n; i++) { const a = b.turn + half + ((TAU - half * 2) * (i + 0.5)) / n, v = 0.35 + r() * 1, x = Math.cos(a) * (R + v * age), y = Math.sin(a) * (R + v * age) + 1.2 * age * age, turn = a + Math.PI / 2 + (r() - 0.5) * 12 * age, l = ((TAU * R) / n) * 0.42 * (1 - age / 1.3); g.strokeStyle = shade(tone, hue(b.ring), 68, 1 - age / 1.3); g.beginPath(); g.moveTo(x - Math.cos(turn) * l, y - Math.sin(turn) * l); g.lineTo(x + Math.cos(turn) * l, y + Math.sin(turn) * l); g.stroke(); }
  }
  for (let i = 0, n = s.trail.length / 2; i < n; i++) { g.fillStyle = shade(tone, 0, 72, (i / n) ** 2 * 0.5); g.beginPath(); g.arc(s.trail[i * 2], s.trail[i * 2 + 1], BALL * (0.25 + 0.7 * (i / n)), 0, TAU); g.fill(); }
  ball(g, s.x, s.y, BALL, tone, 0, 74); g.restore();
}

/* ---- Marbles fall through pins ---- */

const ROWS = 9, WIDE = 1.5, DROP = 0.22, PIN = 0.0135, MARBLE = 0.0265, SLOTS = 9;
interface Marble { x: number; y: number; vx: number; vy: number; turn: number; in: number }
interface Board { all: Marble[]; lit: number[]; full: number[]; flash: number[] }
/** Pins in a field 1.5 wide and 1 high; every other row is shifted by half a step. */
const PINS = Array.from({ length: ROWS }, (_, r) => Array.from({ length: r % 2 ? 9 : 10 }, (_, c) => ({ x: (c + (r % 2 ? 1 : 0.5)) * (WIDE / 10), y: 0.13 + r * 0.085 }))).flat();
function moveBoard(s: Board, dt: number, n: number) {
  const t = n * dt;
  if (n % Math.round(DROP / dt) === 0) { const r = dice(n + 9); s.all.push({ x: WIDE / 2 + (r() - 0.5) * 0.5, y: -0.06, vx: (r() - 0.5) * 0.3, vy: 0.2, turn: (n / 72) % 9 * 26 - 60, in: -1 }); }
  for (const m of s.all) {
    if (m.in >= 0) continue; m.vy += 2.1 * dt; m.vx *= 1 - 0.25 * dt; m.x += m.vx * dt; m.y += m.vy * dt;
    if (m.x < MARBLE) { m.x = MARBLE; m.vx = Math.abs(m.vx) * 0.6; } if (m.x > WIDE - MARBLE) { m.x = WIDE - MARBLE; m.vx = -Math.abs(m.vx) * 0.6; }
    for (const [i, p] of PINS.entries()) { const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy), reach = PIN + MARBLE; if (d < reach && d > 1e-5) { const nx = dx / d, ny = dy / d, v = m.vx * nx + m.vy * ny; m.x = p.x + nx * reach; m.y = p.y + ny * reach; if (v < 0) { const e = 1.52, k = (dice(n * 7 + i)() - 0.5) * 0.35; m.vx -= e * v * nx - k; m.vy -= e * v * ny; s.lit[i] = t; } } }
    // Two marbles push each other apart.
    for (const o of s.all) if (o !== m && o.in < 0) { const dx = m.x - o.x, dy = m.y - o.y, d = Math.hypot(dx, dy); if (d < MARBLE * 2 && d > 1e-5) { const nx = dx / d, ny = dy / d, v = (m.vx - o.vx) * nx + (m.vy - o.vy) * ny, push = (MARBLE * 2 - d) / 2; m.x += nx * push; m.y += ny * push; o.x -= nx * push; o.y -= ny * push; if (v < 0) { m.vx -= v * nx * 0.8; m.vy -= v * ny * 0.8; o.vx += v * nx * 0.8; o.vy += v * ny * 0.8; } } }
    if (m.y > 1 - MARBLE) { m.in = t; const k = Math.max(0, Math.min(SLOTS - 1, Math.floor((m.x / WIDE) * SLOTS))); s.full[k]++; s.flash[k] = t; }
  }
  if (n % 60 === 0) s.all = s.all.filter((m) => m.in < 0 || t - m.in < 0.4);
}
const board = new Walk<Board>(() => ({ all: [], lit: PINS.map(() => -9), full: Array(SLOTS).fill(0), flash: Array(SLOTS).fill(-9) }), moveBoard);
export function drawMarbles(g: Ctx, t: number, w: number, h: number, tone: Tone) {
  // It starts with the board already full of movement.
  const now = t + 4, s = board.at(now), k = Math.max(w / WIDE, h); floor(g, w, h, tone); g.save(); g.translate((w - k * WIDE) / 2, h - k); g.scale(k, k);
  const most = Math.max(1, ...s.full), wide = WIDE / SLOTS;
  for (let i = 0; i < SLOTS; i++) { const glow = Math.max(0, 1 - (now - s.flash[i]) / 0.5), high = 0.03 + 0.11 * (s.full[i] / most), turn = Math.abs(i - (SLOTS - 1) / 2) * 24 - 30; g.fillStyle = shade(tone, turn, 48 + glow * 34, 0.92); g.beginPath(); g.roundRect(i * wide + 0.008, 1 - high, wide - 0.016, high + 0.05, 0.012); g.fill(); }
  for (const [i, p] of PINS.entries()) { const glow = Math.max(0, 1 - (now - s.lit[i]) / 0.35); if (glow > 0) { g.fillStyle = shade(tone, 0, 80, glow * 0.3); g.beginPath(); g.arc(p.x, p.y, PIN * (1.3 + glow * 1.6), 0, TAU); g.fill(); } g.fillStyle = shade(tone, 0, 70 + glow * 26, 1, 12 + glow * 60); g.beginPath(); g.arc(p.x, p.y, PIN, 0, TAU); g.fill(); }
  for (const m of s.all) { const gone = m.in >= 0 ? (now - m.in) / 0.25 : 0; if (gone < 1) { g.globalAlpha = 1 - gone; ball(g, m.x, m.y, MARBLE * (1 + gone * 0.7), tone, m.turn, 60); g.globalAlpha = 1; } }
  g.restore();
}

/* ---- Dots on arcs, each a little slower than the one inside it ---- */

const ARCS = 16, CYCLE = 90;
export function drawRhythm(g: Ctx, t: number, w: number, h: number, tone: Tone) {
  floor(g, w, h, tone); const R = Math.min(w * 0.47, h * 0.9), cx = w / 2, cy = h / 2 + R * 0.46; g.lineCap = 'round';
  for (let i = 0; i < ARCS; i++) {
    const r = R * (0.1 + (0.9 * (i + 1)) / ARCS), laps = 74 - i * 2, half = CYCLE / laps, n = Math.floor((t + 0.35) / half), p = (t + 0.35) / half - n, a = Math.PI * (n % 2 ? 2 - p : 1 + p), since = p * half, glow = n || p > 0 ? Math.max(0, 1 - since / 0.5) : 0, turn = (i / ARCS) * 150 - 50;
    g.strokeStyle = shade(tone, turn, 50 + glow * 32, 0.34 + glow * 0.6); g.lineWidth = R * (0.006 + glow * 0.006); g.beginPath(); g.arc(cx, cy, r, Math.PI, TAU); g.stroke();
    const end = n % 2 ? 1 : -1; if (glow > 0) { g.strokeStyle = shade(tone, turn, 88, glow); g.lineWidth = R * 0.006; g.beginPath(); g.arc(cx + end * r, cy, R * (0.02 + (1 - glow) * 0.05), 0, TAU); g.stroke(); }
    for (let k = 9; k >= 1; k--) { const q = a + (n % 2 ? 1 : -1) * Math.min(k * 0.028, Math.PI * p); g.fillStyle = shade(tone, turn, 70, 0.3 * (1 - k / 10)); g.beginPath(); g.arc(cx + Math.cos(q) * r, cy + Math.sin(q) * r, R * 0.017 * (1 - k / 14), 0, TAU); g.fill(); }
    ball(g, cx + Math.cos(a) * r, cy + Math.sin(a) * r, R * 0.02, tone, turn, 72);
  }
}
