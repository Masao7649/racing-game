// track.js — the Sunset Coast Grand Prix circuit.
// Builds the closed-loop centreline (a Catmull-Rom spline through the control points),
// samples it densely, and answers every geometric question the game needs:
// nearest sample, off-track tests, points/tangents at a lap distance, checkpoints
// and boost pads. It also paints the static coastal world (ocean, beach, grass,
// road, kerbs, grandstand, trees) once to an offscreen canvas.

export const WORLD_WIDTH = 3600;
export const WORLD_HEIGHT = 2400;
export const ROAD_HALF_WIDTH = 78;
export const SAMPLES_PER_SEGMENT = 48;

// Control points, clockwise from the south start straight. The circuit's shape:
// long start straight, hairpin (Turn 1), S-curves, a sweeping carousel, a tight
// chicane, then the back straight home.
export const TRACK_CONTROL_POINTS = [
  [700, 1950], [1500, 1960], [2400, 1900], [3050, 1720],
  [3300, 1250], [3150, 780], [2650, 620], [2150, 760],
  [1700, 520], [1050, 560], [600, 820], [430, 1300],
  [620, 1660], [480, 1860],
];

export const CHECKPOINT_FRACTIONS = [0.25, 0.5, 0.75];

// Two boost pads on the south straight, as world points; buildTrack resolves
// them to sample indices.
const BOOST_PAD_POINTS = [[1250, 1955], [2050, 1925]];
const BOOST_PAD_HALF_SPAN = 5; // samples either side of the pad centre

/** Deterministic seeded random (mulberry32) so the world paints the same every run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t
    + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
    + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t
    + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
    + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return { x, y };
}

/** Sample the closed Catmull-Rom spline through the control points. */
export function sampleTrackSpline(points, subdivisionsPerSegment) {
  const samples = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < subdivisionsPerSegment; j++) {
      samples.push(catmullRomPoint(p0, p1, p2, p3, j / subdivisionsPerSegment));
    }
  }
  return samples;
}

function wrapIndex(track, index) {
  const n = track.samples.length;
  return ((index % n) + n) % n;
}

function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/** Build the track object: samples, arc lengths, checkpoints, boost pads. */
export function buildTrack() {
  const samples = sampleTrackSpline(TRACK_CONTROL_POINTS, SAMPLES_PER_SEGMENT);
  const count = samples.length;
  const cumulative = new Float64Array(count + 1);
  cumulative[0] = 0;
  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    cumulative[i + 1] = cumulative[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  const lapLength = cumulative[count];
  const spacing = lapLength / count;

  const track = {
    samples,
    count,
    cumulative,
    lapLength,
    spacing,
    checkpoints: CHECKPOINT_FRACTIONS.map((f) => f * lapLength),
    boostPads: [],
  };

  // Resolve the boost pads to sample indices.
  for (const [px, py] of BOOST_PAD_POINTS) {
    const near = nearestSampleIndex(track, px, py, undefined);
    track.boostPads.push({ centerIndex: near.index, halfSpan: BOOST_PAD_HALF_SPAN });
  }
  return track;
}

/** Nearest sample to a point. With a hint index, searches a window around it
 *  (cars move continuously, so the nearest sample never jumps far); without a
 *  hint, scans the whole circuit once. */
export function nearestSampleIndex(track, x, y, hintIndex) {
  const { samples, count } = track;
  let bestIndex = 0;
  let bestDistSq = Infinity;
  const consider = (i) => {
    const s = samples[i];
    const dx = s.x - x;
    const dy = s.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistSq) { bestDistSq = d; bestIndex = i; }
  };
  if (hintIndex === undefined || hintIndex === null) {
    for (let i = 0; i < count; i++) consider(i);
  } else {
    // A narrow window: a car moves a fraction of a sample per step, and a
    // wide window can snap the hint across the infield to a parallel arm of
    // the circuit. Twenty samples is ~230 units of slack either way.
    const window = 20;
    for (let k = -window; k <= window; k++) consider(wrapIndex(track, hintIndex + k));
  }
  return { index: bestIndex, dist: Math.sqrt(bestDistSq) };
}

/** Is a point off the road? Returns the off-track flag, distance to the
 *  centreline and the nearest sample index (for callers to keep as a hint). */
export function testOffTrack(track, x, y, hintIndex) {
  const near = nearestSampleIndex(track, x, y, hintIndex);
  return { off: near.dist > ROAD_HALF_WIDTH, dist: near.dist, index: near.index };
}

/** Tangent angle of the centreline at a sample index. */
export function tangentAngleAt(track, index) {
  const a = track.samples[wrapIndex(track, index - 1)];
  const b = track.samples[wrapIndex(track, index + 1)];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** Unit normal (left of the direction of travel) at a sample index. */
export function normalAt(track, index) {
  const a = tangentAngleAt(track, index);
  return { x: -Math.sin(a), y: Math.cos(a) };
}

/** Point on the centreline at a lap distance (wraps), with tangent and index. */
export function pointAtDistance(track, distance) {
  const L = track.lapLength;
  let d = ((distance % L) + L) % L;
  const { cumulative, samples, count } = track;
  let lo = 0;
  let hi = count;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= d) lo = mid; else hi = mid;
  }
  const segStart = cumulative[lo];
  const segEnd = cumulative[lo + 1];
  const t = segEnd > segStart ? (d - segStart) / (segEnd - segStart) : 0;
  const a = samples[lo];
  const b = samples[(lo + 1) % count];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: tangentAngleAt(track, lo),
    index: lo,
  };
}

/** True when a sample index sits on a boost pad. */
export function isOnBoostPad(track, index) {
  for (const pad of track.boostPads) {
    let diff = Math.abs(index - pad.centerIndex);
    if (diff > track.count / 2) diff = track.count - diff;
    if (diff <= pad.halfSpan) return true;
  }
  return false;
}

/** Total heading change of the centreline over the next `lookahead` world
 *  units from a sample index — how twisty the road ahead is. */
export function headingChangeAhead(track, index, lookahead) {
  const steps = Math.max(1, Math.round(lookahead / track.spacing));
  let total = 0;
  let prev = tangentAngleAt(track, index);
  for (let k = 1; k <= steps; k++) {
    const a = tangentAngleAt(track, index + k);
    total += Math.abs(wrapAngle(a - prev));
    prev = a;
  }
  return total;
}

/** Is a world point on sand (the beach strip along the west edge)? */
export function isOnSand(x) {
  return x >= 330 && x < 480;
}

// ---- painting the static world -------------------------------------------

const GRANDSTAND = { x0: 860, y0: 2075, x1: 1540, y1: 2235 };

function drawRoadPath(ctx, track) {
  ctx.beginPath();
  ctx.moveTo(track.samples[0].x, track.samples[0].y);
  for (let i = 1; i < track.count; i++) ctx.lineTo(track.samples[i].x, track.samples[i].y);
  ctx.closePath();
}

function drawOffsetPath(ctx, track, offset) {
  ctx.beginPath();
  for (let i = 0; i <= track.count; i++) {
    const idx = i % track.count;
    const s = track.samples[idx];
    const n = normalAt(track, idx);
    const x = s.x + n.x * offset;
    const y = s.y + n.y * offset;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
}

function drawKerbs(ctx, track) {
  const step = 14;
  for (let i = 0; i < track.count; i += step) {
    const red = ((i / step) | 0) % 2 === 0;
    ctx.fillStyle = red ? '#d23b2e' : '#f4f1e8';
    for (const side of [-1, 1]) {
      const s = track.samples[i];
      const n = normalAt(track, i);
      const a = tangentAngleAt(track, i);
      ctx.save();
      ctx.translate(s.x + n.x * side * (ROAD_HALF_WIDTH + 6), s.y + n.y * side * (ROAD_HALF_WIDTH + 6));
      ctx.rotate(a);
      ctx.fillRect(-track.spacing * step * 0.28, -6, track.spacing * step * 0.56, 12);
      ctx.restore();
    }
  }
}

function drawStartLine(ctx, track) {
  const s = track.samples[0];
  const a = tangentAngleAt(track, 0);
  const cols = 10;
  const rows = 2;
  const w = ROAD_HALF_WIDTH * 2;
  const cellW = w / cols;
  const cellH = 11;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(a);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#ffffff';
      ctx.fillRect(-w / 2 + c * cellW, -cellH + r * cellH, cellW, cellH);
    }
  }
  ctx.restore();
}

function drawBoostPad(ctx, track, pad) {
  const s = track.samples[pad.centerIndex];
  const a = tangentAngleAt(track, pad.centerIndex);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(a);
  ctx.fillStyle = '#22d3ee';
  ctx.shadowColor = '#22d3ee';
  ctx.shadowBlur = 18;
  for (let k = -1; k <= 1; k++) {
    const cx = k * 26;
    ctx.beginPath();
    ctx.moveTo(cx - 14, -34);
    ctx.lineTo(cx + 2, 0);
    ctx.lineTo(cx - 14, 34);
    ctx.lineTo(cx - 2, 34);
    ctx.lineTo(cx + 14, 0);
    ctx.lineTo(cx - 2, -34);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawGrandstand(ctx, random) {
  const g = GRANDSTAND;
  ctx.fillStyle = '#5b6470';
  ctx.fillRect(g.x0, g.y0, g.x1 - g.x0, g.y1 - g.y0);
  // Four seating tiers with a crowd of coloured dots.
  const tierH = (g.y1 - g.y0 - 24) / 4;
  const crowd = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#e7e5e4', '#a78bfa'];
  for (let t = 0; t < 4; t++) {
    const y = g.y0 + 14 + t * tierH;
    ctx.fillStyle = t % 2 === 0 ? '#8b95a1' : '#7c8794';
    ctx.fillRect(g.x0 + 8, y, g.x1 - g.x0 - 16, tierH - 6);
    for (let x = g.x0 + 20; x < g.x1 - 14; x += 16) {
      ctx.fillStyle = crowd[Math.floor(random() * crowd.length)];
      ctx.beginPath();
      ctx.arc(x, y + (tierH - 6) / 2, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Roof and posts.
  ctx.fillStyle = '#8f2d23';
  ctx.fillRect(g.x0 - 12, g.y0 - 16, g.x1 - g.x0 + 24, 18);
  ctx.fillStyle = '#3f4750';
  for (let x = g.x0 + 30; x < g.x1; x += 160) ctx.fillRect(x, g.y0 - 16, 8, 18);
  // Dark fascia strip across the front of the stand.
  ctx.fillStyle = '#1c2733';
  ctx.fillRect(g.x0, g.y1 - 30, g.x1 - g.x0, 30);
}

function drawTrees(ctx, track, random) {
  const placed = [];
  let tries = 0;
  while (placed.length < 110 && tries < 3000) {
    tries++;
    const x = 520 + random() * 3030;
    const y = 60 + random() * 2280;
    if (x > GRANDSTAND.x0 - 60 && x < GRANDSTAND.x1 + 60 && y > GRANDSTAND.y0 - 80 && y < GRANDSTAND.y1 + 60) continue;
    let clear = true;
    for (let i = 0; i < track.count; i += 6) {
      const s = track.samples[i];
      const dx = s.x - x;
      const dy = s.y - y;
      if (dx * dx + dy * dy < 150 * 150) { clear = false; break; }
    }
    if (!clear) continue;
    placed.push({ x, y, r: 16 + random() * 14 });
  }
  for (const t of placed) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(t.x + 5, t.y + 7, t.r, t.r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(t.x - 3, t.y - 2, 6, 12);
    const greens = ['#1f6b2f', '#2c8a3e', '#3fae52'];
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = greens[k];
      ctx.beginPath();
      ctx.arc(t.x + (k - 1) * t.r * 0.45, t.y - k * 4, t.r * (0.75 - k * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Paint the whole static world to a fresh offscreen canvas (browser only).
 *  `seed` makes the trees and crowd deterministic. */
export function paintWorldCanvas(track, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT;
  const ctx = canvas.getContext('2d');
  const random = mulberry32(seed);

  // Grass.
  ctx.fillStyle = '#4a9e57';
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.arc(random() * WORLD_WIDTH, random() * WORLD_HEIGHT, 20 + random() * 60, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ocean along the west edge, then the sandy beach.
  const ocean = ctx.createLinearGradient(0, 0, 330, 0);
  ocean.addColorStop(0, '#155e8a');
  ocean.addColorStop(1, '#2f8fc4');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, 330, WORLD_HEIGHT);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 3;
  for (let y = 40; y < WORLD_HEIGHT; y += 130) {
    ctx.beginPath();
    ctx.moveTo(18, y);
    ctx.quadraticCurveTo(90, y - 18, 170, y);
    ctx.quadraticCurveTo(250, y + 18, 315, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#e8d29a';
  ctx.fillRect(330, 0, 150, WORLD_HEIGHT);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = 'rgba(120,90,40,0.25)';
    ctx.fillRect(335 + random() * 140, random() * WORLD_HEIGHT, 3, 3);
  }

  // Road: dark base, asphalt, kerbs, edge lines, dashed centre line.
  drawRoadPath(ctx, track);
  ctx.fillStyle = '#33363c';
  ctx.strokeStyle = '#33363c';
  ctx.lineWidth = ROAD_HALF_WIDTH * 2 + 12;
  ctx.lineJoin = 'round';
  ctx.stroke();
  drawRoadPath(ctx, track);
  ctx.strokeStyle = '#3f4249';
  ctx.lineWidth = ROAD_HALF_WIDTH * 2;
  ctx.stroke();
  drawKerbs(ctx, track);
  drawOffsetPath(ctx, track, ROAD_HALF_WIDTH - 8);
  ctx.strokeStyle = '#f4f1e8';
  ctx.lineWidth = 3;
  ctx.stroke();
  drawOffsetPath(ctx, track, -(ROAD_HALF_WIDTH - 8));
  ctx.stroke();
  drawRoadPath(ctx, track);
  ctx.strokeStyle = 'rgba(244,241,232,0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.setLineDash([]);

  drawStartLine(ctx, track);
  for (const pad of track.boostPads) drawBoostPad(ctx, track, pad);
  drawGrandstand(ctx, random);
  drawTrees(ctx, track, random);
  return canvas;
}
