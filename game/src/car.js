// car.js — one race car: arcade physics, open-wheeler drawing, drift and dust.
//
// The model is deliberately simple and forgiving: throttle accelerates toward a
// top speed, steering rate scales with speed, and hard steering at speed makes
// the rear step out (drift) instead of gripping. Off-track running caps the top
// speed and throws dust.

import { ROAD_HALF, nearestSample, offTrackDistance, pointAhead, BOOST_PADS, SAMPLES } from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;
const COLLIDE_R = 20;

const TOP_SPEED = 210; // world units / second on asphalt (~200 km/h on the HUD scale)
const OFFTRACK_TOP = 90;
const ACCEL = 200;
const BRAKE = 320;
const REVERSE_TOP = 60;
const STEER_RATE = 2.9; // radians / second at full lock and full speed

export function makeCar({ x, y, angle, color, name, isPlayer = false, sample = 0, dist = 0 }) {
  return {
    x, y, angle,
    speed: 0, // signed, forward positive
    drift: 0, // lateral slide velocity, decays fast
    color, name, isPlayer,
    offTrack: false,
    onBoost: false,
    sample, // nearest centreline sample (from the grid slot, or 0)
    prevSample: sample,
    dist, // continuous lap distance (negative on the grid, behind the line)
    lap: 0, // completed laps
    checkpoints: [false, false, false],
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    finished: false,
    finishTime: null,
    // Render-only state, filled by the loop.
    skid: false,
    dust: 0,
  };
}

/**
 * Drive the car one step. `input` is { throttle: -1..1, steer: -1..1 } where
 * throttle > 0 accelerates, < 0 brakes then reverses. Returns events for the
 * caller to turn into particles/sound: { drifted, offTrack, boosted }.
 */
export function stepCar(car, input, dt, particles) {
  const events = { drifted: false, offTrack: false, boosted: false };

  // Where am I on the circuit?
  car.sample = nearestSample(car.x, car.y, car.sample);
  car.offTrack = offTrackDistance(car.x, car.y, car.sample) > 0;
  const top = car.offTrack ? OFFTRACK_TOP : TOP_SPEED;

  // Boost pads: only on the asphalt, only while moving forward.
  car.onBoost = false;
  if (!car.offTrack && car.speed > 0) {
    for (const pad of BOOST_PADS) {
      const s = SAMPLES[pad.index];
      if (Math.abs(car.x - s.x) < pad.half && Math.abs(car.y - s.y) < pad.half) {
        car.onBoost = true;
        events.boosted = true;
      }
    }
  }

  // Longitudinal: throttle, brake/reverse, drag, boost.
  const accel = car.offTrack ? ACCEL * 0.45 : ACCEL;
  if (input.throttle > 0) {
    car.speed += accel * input.throttle * dt;
  } else if (input.throttle < 0) {
    if (car.speed > 30) car.speed -= BRAKE * dt; // braking
    else car.speed -= ACCEL * 0.6 * dt; // reversing
  }
  if (car.onBoost) car.speed += 150 * dt;
  car.speed -= car.speed * 0.35 * dt; // drag
  if (car.offTrack) car.speed -= car.speed * 0.9 * dt; // grass drag
  if (car.speed > top + (car.onBoost ? 90 : 0)) car.speed = top + (car.onBoost ? 90 : 0);
  if (car.speed < -REVERSE_TOP) car.speed = -REVERSE_TOP;
  if (Math.abs(car.speed) < 4 && input.throttle === 0) car.speed = 0;

  // Steering: full lock only matters with speed; at a standstill the car pivots little.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 75);
  const steer = input.steer * STEER_RATE * speedFactor * (car.speed < 0 ? -1 : 1);
  car.angle += steer * dt;

  // Drift: hard steering at speed slides the rear out and lays rubber.
  const wantDrift = Math.abs(input.steer) > 0.75 && Math.abs(car.speed) > 130;
  if (wantDrift) {
    car.drift += input.steer * 90 * dt;
    events.drifted = true;
    car.skid = true;
  } else {
    car.skid = false;
  }
  car.drift -= car.drift * 6 * dt;
  if (Math.abs(car.drift) > 55) car.drift = Math.sign(car.drift) * 55;

  // Move: forward along the heading plus the lateral slide.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const px = -fy;
  const py = fx;
  car.x += (fx * car.speed + px * car.drift) * dt;
  car.y += (fy * car.speed + py * car.drift) * dt;

  // Skid marks and dust, capped by the particle system itself.
  if (events.drifted && particles) {
    particles.pushSkid(car.x - fx * 14, car.y - fy * 14, car.angle);
    particles.pushSkid(car.x + fx * 14, car.y + fy * 14, car.angle);
  }
  if (car.offTrack && Math.abs(car.speed) > 60 && particles) {
    particles.pushDust(car.x, car.y);
    events.offTrack = true;
  }

  // Keep the car inside the world.
  car.x = Math.max(40, Math.min(3560, car.x));
  car.y = Math.max(40, Math.min(2360, car.y));
  return events;
}

/** Resolve a bumper-to-bumper collision between two cars: push apart, lose speed. */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = COLLIDE_R * 2;
  if (d >= min || d === 0) return false;
  const push = (min - d) / 2;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  // The slower car takes the bigger hit; both lose some pace.
  const aSpeed = a.speed;
  const bSpeed = b.speed;
  a.speed = aSpeed * 0.82 + bSpeed * 0.08;
  b.speed = bSpeed * 0.82 + aSpeed * 0.08;
  return true;
}

/** Where this car is along the lap, for the race logic (see race.js). */
export function sampleDistance(car) {
  return car.sample;
}

export { pointAhead };

/** km/h shown on the HUD: the world scale is ~0.37 km/h per unit/s. */
export function kmh(car) {
  return Math.round(Math.abs(car.speed) * 0.95);
}

// --- drawing ----------------------------------------------------------------

/** An open-wheeler silhouette: nose, wings, four exposed wheels, helmet. */
export function drawCar(g, car) {
  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);

  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.30)';
  g.beginPath();
  g.ellipse(2, 4, CAR_LENGTH / 2 + 3, CAR_WIDTH / 2 + 4, 0, 0, Math.PI * 2);
  g.fill();

  // Wheels (four black rounded rects sticking out).
  g.fillStyle = '#141414';
  const wheelW = 12;
  const wheelH = 8;
  for (const [wx, wy] of [[15, -16], [15, 10], [-15, -16], [-15, 10]]) {
    g.fillRect(wx - wheelW / 2, wy - wheelH / 2 + (wy < 0 ? -2 : 2), wheelW, wheelH);
  }

  // Rear wing + nose.
  g.fillStyle = shade(car.color, -40);
  g.fillRect(-CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 1, 7, CAR_WIDTH + 2);
  g.fillStyle = shade(car.color, 25);
  g.beginPath();
  g.moveTo(CAR_LENGTH / 2 - 4, -7);
  g.lineTo(CAR_LENGTH / 2 + 8, 0);
  g.lineTo(CAR_LENGTH / 2 - 4, 7);
  g.closePath();
  g.fill();

  // Body.
  g.fillStyle = car.color;
  g.beginPath();
  g.roundRect(-CAR_LENGTH / 2 + 4, -9, CAR_LENGTH - 12, 18, 8);
  g.fill();
  // Cockpit + helmet.
  g.fillStyle = '#1c1e22';
  g.beginPath();
  g.ellipse(-2, 0, 8, 6.5, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = car.isPlayer ? '#fff' : '#ffd23e';
  g.beginPath();
  g.arc(1, 0, 4.5, 0, Math.PI * 2);
  g.fill();
  // Racing number on the nose for the player.
  if (car.isPlayer) {
    g.fillStyle = '#111';
    g.font = 'bold 11px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('7', 12, 0);
  }
  // Boost flame.
  if (car.onBoost) {
    g.fillStyle = 'rgba(0,220,255,0.9)';
    g.beginPath();
    g.moveTo(-CAR_LENGTH / 2 - 2, -6);
    g.lineTo(-CAR_LENGTH / 2 - 18 - Math.random() * 10, 0);
    g.lineTo(-CAR_LENGTH / 2 - 2, 6);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const gg = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `rgb(${r},${gg},${b})`;
}
