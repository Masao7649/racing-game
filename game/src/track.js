// track.js — the Sunset Coast circuit: centreline, road rendering, off-track test, checkpoints.
//
// The circuit is a closed Catmull-Rom spline through hand-placed control points. It is
// sampled once into a dense polyline; every other system (physics, AI, laps, minimap)
// works off those samples, so the track shape is defined in exactly one place.

export const WORLD = { width: 3600, height: 2400 };
export const ROAD_HALF = 78; // half the drivable asphalt width, in world units
export const TOTAL_LAPS = 3;

// Control points, clockwise from the start/finish straight on the south side.
// The west edge runs along the coast (water + sand), the east side climbs through the hills.
const CONTROL = [
  [700, 1950], [1500, 1960], [2400, 1900], [3050, 1720], [3300, 1250],
  [3150, 780], [2650, 620], [2150, 760], [1700, 520], [1050, 560],
  [600, 820], [430, 1300], [620, 1660], [480, 1860],
];

// --- spline -----------------------------------------------------------------

/** One Catmull-Rom segment between p1 and p2, eased by its neighbours. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

/** Dense centreline samples: { x, y, angle, curve } where curve is |turn| ahead. */
function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  const SUB = 48; // subdivisions per control segment
  for (let i = 0; i < n; i += 1) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < SUB; s += 1) {
      const t = s / SUB;
      pts.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
        angle: 0,
        curve: 0,
      });
    }
  }
  // Tangent angle + curvature from neighbours.
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[(i - 1 + pts.length) % pts.length];
    const b = pts[(i + 1) % pts.length];
    pts[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  for (let i = 0; i < pts.length; i += 1) {
    let turn = 0;
    for (let k = 1; k <= 8; k += 1) {
      const a = pts[(i + k - 1) % pts.length].angle;
      const b = pts[(i + k) % pts.length].angle;
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      turn += Math.abs(d);
    }
    pts[i].curve = turn; // total turn over the next 8 samples: 0 = straight
  }
  return pts;
}

export const SAMPLES = buildSamples();
export const SAMPLE_COUNT = SAMPLES.length;

// Cumulative distance along the centreline, so a sample index maps to metres.
const SEG_LEN = [];
let TRACK_LENGTH = 0;
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const a = SAMPLES[i];
  const b = SAMPLES[(i + 1) % SAMPLE_COUNT];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  SEG_LEN.push(len);
  TRACK_LENGTH += len;
}
export { TRACK_LENGTH };

// Checkpoints at 25/50/75% of a lap; the start line is 0%/100%.
export const CHECKPOINTS = [0.25, 0.5, 0.75].map((f) => f * TRACK_LENGTH);

// Boost pads sit on the long south straight (samples near the start line).
export const BOOST_PADS = [
  { index: Math.floor(SAMPLE_COUNT * 0.06), half: 90 },
  { index: Math.floor(SAMPLE_COUNT * 0.12), half: 90 },
];

// --- queries ----------------------------------------------------------------

/** Index of the centreline sample nearest (x, y); `hint` narrows the search. */
export function nearestSample(x, y, hint = 0) {
  let best = hint;
  let bestD = Infinity;
  // A window around the hint covers a car moving at full speed; fall back to a
  // full scan when the hint is stale (teleports, race start).
  const windows = [[hint - 60, hint + 60], [0, SAMPLE_COUNT]];
  for (const [lo, hi] of windows) {
    for (let i = lo; i <= hi; i += 1) {
      const s = SAMPLES[((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT];
      const dx = s.x - x;
      const dy = s.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = ((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
      }
    }
    if (bestD < ROAD_HALF * ROAD_HALF * 4) break;
  }
  return best;
}

/** Signed distance from (x, y) to the centreline; negative = inside the road. */
export function offTrackDistance(x, y, hint = 0) {
  const i = nearestSample(x, y, hint);
  const s = SAMPLES[i];
  return Math.hypot(s.x - x, s.y - y) - ROAD_HALF;
}

/** Distance along the lap (0..TRACK_LENGTH) for a sample index. */
export function distanceAt(index) {
  let d = 0;
  for (let i = 0; i < index; i += 1) d += SEG_LEN[i];
  return d;
}

/** Point on the centreline `ahead` metres past sample `index`, plus its angle. */
export function pointAhead(index, ahead) {
  let i = ((index % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
  let left = ahead;
  while (left > 0) {
    const step = SEG_LEN[i];
    if (step >= left) {
      const f = left / step;
      const a = SAMPLES[i];
      const b = SAMPLES[(i + 1) % SAMPLE_COUNT];
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: a.angle, index: i };
    }
    left -= step;
    i = (i + 1) % SAMPLE_COUNT;
  }
  const s = SAMPLES[i];
  return { x: s.x, y: s.y, angle: s.angle, index: i };
}

// --- static scenery ---------------------------------------------------------

/** Seeded RNG so trees and crowd dots land the same way every run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Paint the whole world once onto an offscreen canvas: grass, coast water and
 * sand on the west edge, the asphalt ribbon with kerbs, the checkered start
 * line, boost pads, trees and the grandstand. The game then blits this canvas
 * every frame instead of re-stroking the track.
 */
export function paintWorld(seed = 7) {
  const rng = mulberry32(seed);
  const cv = document.createElement('canvas');
  cv.width = WORLD.width;
  cv.height = WORLD.height;
  const g = cv.getContext('2d');

  // Grass base with a subtle mow pattern.
  g.fillStyle = '#3f8f3a';
  g.fillRect(0, 0, WORLD.width, WORLD.height);
  g.fillStyle = '#38853a';
  for (let y = 0; y < WORLD.height; y += 120) {
    if ((y / 120) % 2 === 0) g.fillRect(0, y, WORLD.width, 60);
  }

  // The coast: water on the west edge, a sandy beach between sea and grass.
  g.fillStyle = '#2b7fc4';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(430, 0);
  g.bezierCurveTo(300, 500, 380, 1000, 300, 1500);
  g.bezierCurveTo(250, 1850, 330, 2100, 260, 2400);
  g.lineTo(0, 2400);
  g.closePath();
  g.fill();
  g.strokeStyle = '#f2e3b3';
  g.lineWidth = 46;
  g.beginPath();
  g.moveTo(430, 0);
  g.bezierCurveTo(300, 500, 380, 1000, 300, 1500);
  g.bezierCurveTo(250, 1850, 330, 2100, 260, 2400);
  g.stroke();
  // A few wave strokes in the water.
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 5;
  for (let i = 0; i < 26; i += 1) {
    const wx = 40 + rng() * 220;
    const wy = rng() * WORLD.height;
    g.beginPath();
    g.moveTo(wx, wy);
    g.quadraticCurveTo(wx + 40, wy + 12, wx + 90, wy);
    g.stroke();
  }

  const path = () => {
    g.beginPath();
    g.moveTo(SAMPLES[0].x, SAMPLES[0].y);
    for (let i = 1; i < SAMPLE_COUNT; i += 1) g.lineTo(SAMPLES[i].x, SAMPLES[i].y);
    g.closePath();
  };

  // Kerb: a wide red stroke under the asphalt, peeking out at the edges.
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = '#c33';
  g.lineWidth = ROAD_HALF * 2 + 26;
  path();
  g.stroke();
  // White kerb dashes over the red, so the edge reads red/white.
  g.strokeStyle = '#f4f4f4';
  g.lineWidth = ROAD_HALF * 2 + 26;
  g.setLineDash([90, 90]);
  path();
  g.stroke();
  g.setLineDash([]);

  // Asphalt.
  g.strokeStyle = '#3a3d42';
  g.lineWidth = ROAD_HALF * 2;
  path();
  g.stroke();
  // Centre dashes.
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 5;
  g.setLineDash([46, 60]);
  path();
  g.stroke();
  g.setLineDash([]);
  // Edge lines.
  g.strokeStyle = '#e8e8e8';
  g.lineWidth = 6;
  g.beginPath();
  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const s = SAMPLES[i];
    const nx = Math.cos(s.angle + Math.PI / 2);
    const ny = Math.sin(s.angle + Math.PI / 2);
    const px = s.x + nx * (ROAD_HALF - 8);
    const py = s.y + ny * (ROAD_HALF - 8);
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.stroke();

  // Start/finish line: checkers across the road at sample 0.
  const s0 = SAMPLES[0];
  const nx0 = Math.cos(s0.angle + Math.PI / 2);
  const ny0 = Math.sin(s0.angle + Math.PI / 2);
  const tx0 = Math.cos(s0.angle);
  const ty0 = Math.sin(s0.angle);
  const rows = 2;
  const cols = 10;
  const cellW = (ROAD_HALF * 2) / cols;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      g.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
      const cx = s0.x - nx0 * ROAD_HALF + nx0 * c * cellW + tx0 * r * 14;
      const cy = s0.y - ny0 * ROAD_HALF + ny0 * c * cellW + ty0 * r * 14;
      g.save();
      g.translate(cx, cy);
      g.rotate(s0.angle);
      g.fillRect(0, 0, 15, cellW + 1);
      g.restore();
    }
  }

  // Boost pads: cyan chevrons on the south straight.
  for (const pad of BOOST_PADS) {
    const s = SAMPLES[pad.index];
    g.save();
    g.translate(s.x, s.y);
    g.rotate(s.angle);
    g.fillStyle = 'rgba(0,220,255,0.85)';
    for (let k = -1; k <= 1; k += 1) {
      g.beginPath();
      g.moveTo(-26 + k * 34, -52);
      g.lineTo(0 + k * 34, 0);
      g.lineTo(-26 + k * 34, 52);
      g.lineTo(-8 + k * 34, 52);
      g.lineTo(18 + k * 34, 0);
      g.lineTo(-8 + k * 34, -52);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  // Trees: scattered, never on or near the road.
  for (let i = 0; i < 260; i += 1) {
    const x = 60 + rng() * (WORLD.width - 120);
    const y = 60 + rng() * (WORLD.height - 120);
    if (offTrackDistance(x, y, 0) < 130) continue;
    if (x < 430 && rng() < 0.8) continue; // keep the beach clear
    const r = 14 + rng() * 16;
    g.fillStyle = '#1d5c22';
    g.beginPath();
    g.arc(x, y + 4, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2f9e35';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7ed957';
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, Math.PI * 2);
    g.fill();
  }

  // Grandstand beside the start straight, with a crowd.
  const gx = 700;
  const gy = 2080;
  g.fillStyle = '#5a5f6a';
  g.fillRect(gx - 260, gy, 520, 90);
  g.fillStyle = '#8b93a3';
  g.fillRect(gx - 260, gy, 520, 18);
  for (let i = 0; i < 160; i += 1) {
    g.fillStyle = ['#ff5a5a', '#ffd23e', '#4ea8ff', '#fff', '#ff9de2'][Math.floor(rng() * 5)];
    g.fillRect(gx - 250 + rng() * 500, gy + 26 + rng() * 56, 7, 7);
  }
  g.fillStyle = '#222';
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.fillText('SUNSET COAST GP', gx, gy + 130);

  return cv;
}
