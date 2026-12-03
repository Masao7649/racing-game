// car.js — open-wheeler physics, drawing, drift and dust.
// One car is a point mass with a heading and a velocity vector: the engine pushes
// along the heading, the tyres kill sideways velocity (grip), and steering turns
// the heading at a rate that grows with speed. Drift is a low-grip state that
// leaves skid marks; grass and sand cap the top speed and throw dust.

import { isOnBoostPad, isOnSand, normalAt, pointAtDistance, testOffTrack } from './track.js';

export const CAR_LENGTH = 34;
export const CAR_WIDTH = 18;
export const CAR_RADIUS = 17;

export const TOP_SPEED = 210;        // world units/s (~200 km/h on the HUD)
export const ENGINE_ACCEL = 200;     // units/s^2
export const BRAKE_DECEL = 320;      // units/s^2
export const REVERSE_TOP_SPEED = 60; // units/s
export const STEER_RATE = 2.9;       // rad/s at full speed
export const OFFTRACK_TOP_SPEED = 90;
export const BOOST_TOP_SPEED = 275;
export const BOOST_ACCEL = 260;
export const DRIFT_SPEED = 130;      // above this, hard steering slides the rear

/** Make a car. `input` is reset every step by the driver (player or AI). */
export function createCar({ id, name, color, accent, number, isPlayer }) {
  return {
    id, name, color, accent, number, isPlayer: !!isPlayer,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0, speed: 0,
    trackIndex: 0,
    offTrack: false, onSand: false, onBoost: false,
    drifting: false, dustTimer: 0,
    prevRearLeft: null, prevRearRight: null,
  };
}

/** Put a car on the grid: `distanceBehindLine` world units behind the start
 *  line (negative), `lateral` units left (+) or right (-) of the centreline. */
export function placeCarOnGrid(car, track, distanceBehindLine, lateral) {
  const p = pointAtDistance(track, track.lapLength + distanceBehindLine);
  const n = normalAt(track, p.index);
  car.x = p.x + n.x * lateral;
  car.y = p.y + n.y * lateral;
  car.angle = p.angle;
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.trackIndex = p.index;
  car.offTrack = false;
  car.drifting = false;
  car.prevRearLeft = null;
  car.prevRearRight = null;
}

/** One physics step. `input` is { up, down, brake, steer } with steer in
 *  [-1, 1]. `effects` is { addSkidMark, addDust } (a stub works headlessly). */
export function stepCarPhysics(car, input, dt, track, effects) {
  const test = testOffTrack(track, car.x, car.y, car.trackIndex);
  car.trackIndex = test.index;
  car.offTrack = test.off;
  car.onSand = test.off && isOnSand(car.x);
  car.onBoost = !test.off && isOnBoostPad(track, car.trackIndex);

  // Steer first: the heading turns, then forces act along the new heading.
  const forwardSpeed = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
  const speedFactor = Math.min(Math.abs(forwardSpeed) / 80, 1);
  const direction = forwardSpeed >= 0 ? 1 : -1;
  car.angle += input.steer * STEER_RATE * speedFactor * direction * dt;

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const topSpeed = car.onBoost ? BOOST_TOP_SPEED
    : car.offTrack ? OFFTRACK_TOP_SPEED : TOP_SPEED;

  let ax = 0;
  let ay = 0;
  if (input.up) { ax += fx * ENGINE_ACCEL; ay += fy * ENGINE_ACCEL; }
  if (car.onBoost) { ax += fx * BOOST_ACCEL; ay += fy * BOOST_ACCEL; }
  if (input.brake && forwardSpeed !== 0) {
    const s = forwardSpeed > 0 ? -1 : 1;
    ax += fx * BRAKE_DECEL * s;
    ay += fy * BRAKE_DECEL * s;
  }
  if (input.down) {
    if (forwardSpeed > 2) { ax -= fx * BRAKE_DECEL; ay -= fy * BRAKE_DECEL; }
    else { ax -= fx * ENGINE_ACCEL * 0.7; ay -= fy * ENGINE_ACCEL * 0.7; }
  }
  car.vx += ax * dt;
  car.vy += ay * dt;

  // Rolling drag, then the grip model: split velocity into forward and
  // sideways parts; the tyres scrub the sideways part away (slowly while
  // drifting, which is what makes the rear slide).
  const drag = Math.exp(-0.22 * dt);
  car.vx *= drag;
  car.vy *= drag;
  const fSpeed = car.vx * fx + car.vy * fy;
  let lx = car.vx - fx * fSpeed;
  let ly = car.vy - fy * fSpeed;
  car.drifting = Math.abs(input.steer) > 0.65 && Math.abs(fSpeed) > DRIFT_SPEED;
  const grip = car.drifting ? 2.4 : 9.5;
  const gripFactor = Math.exp(-grip * dt);
  lx *= gripFactor;
  ly *= gripFactor;

  // Cap forward speed (and reverse speed) by trimming velocity along the heading.
  let capped = fSpeed;
  if (capped > topSpeed) capped = topSpeed;
  if (capped < -REVERSE_TOP_SPEED) capped = -REVERSE_TOP_SPEED;
  car.vx = fx * capped + lx;
  car.vy = fy * capped + ly;
  car.speed = capped;

  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Skid marks from the rear wheels while drifting; dust while off-track.
  const rearX = car.x - fx * 13;
  const rearY = car.y - fy * 13;
  const nx = -fy;
  const ny = fx;
  const left = { x: rearX + nx * 8, y: rearY + ny * 8 };
  const right = { x: rearX - nx * 8, y: rearY - ny * 8 };
  if (car.drifting && effects && effects.addSkidMark) {
    if (car.prevRearLeft) {
      effects.addSkidMark(car.prevRearLeft.x, car.prevRearLeft.y, left.x, left.y);
      effects.addSkidMark(car.prevRearRight.x, car.prevRearRight.y, right.x, right.y);
    }
  }
  car.prevRearLeft = left;
  car.prevRearRight = right;
  if (car.offTrack && Math.abs(car.speed) > 40 && effects && effects.addDust) {
    car.dustTimer -= dt;
    if (car.dustTimer <= 0) {
      car.dustTimer = 0.05;
      effects.addDust(rearX, rearY, car.onSand);
    }
  }
}

/** Circle-based collisions: push overlapping cars apart and bleed speed. */
export function resolveCarCollisions(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = CAR_RADIUS * 2;
      if (dist === 0 || dist >= minDist) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      // A soft bounce along the contact normal, plus a speed penalty.
      const relVx = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relVx < 0) {
        const impulse = -relVx * 0.45;
        a.vx -= nx * impulse;
        a.vy -= ny * impulse;
        b.vx += nx * impulse;
        b.vy += ny * impulse;
      }
      // Only a real hit (closing fast) bleeds speed. A light touch just
      // separates the cars — damping every contact would cap two cars that
      // stay bumper-to-bumper at a crawl.
      if (relVx < -20) {
        a.vx *= 0.94; a.vy *= 0.94;
        b.vx *= 0.94; b.vy *= 0.94;
      }
    }
  }
}

/** Draw one open-wheeler: shadow, four exposed wheels, tapered body, rear wing,
 *  helmet, and its number on the nose. */
export function drawCar(ctx, car) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Soft shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(2, 3, CAR_LENGTH * 0.62, CAR_WIDTH * 0.62, car.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.angle);
  // Four exposed wheels.
  ctx.fillStyle = '#141414';
  const wheelX = [-11, 11];
  const wheelY = [-10.5, 10.5];
  for (const wx of wheelX) {
    for (const wy of wheelY) {
      ctx.fillRect(wx - 5, wy - 3, 10, 6);
    }
  }
  // Body: nose cone, cockpit tub, sidepods.
  ctx.fillStyle = car.color;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(10, -5.5);
  ctx.lineTo(-8, -7);
  ctx.lineTo(-14, -6);
  ctx.lineTo(-14, 6);
  ctx.lineTo(-8, 7);
  ctx.lineTo(10, 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(-6, -6, 14, 3);
  // Rear wing.
  ctx.fillStyle = '#1c1c22';
  ctx.fillRect(-18, -10, 4, 20);
  ctx.fillStyle = car.color;
  ctx.fillRect(-18, -10, 2, 20);
  // Helmet.
  ctx.fillStyle = car.accent;
  ctx.beginPath();
  ctx.arc(1, 0, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.arc(2.2, -1.2, 1.8, 0, Math.PI * 2);
  ctx.fill();
  // Number on the nose.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 9px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), 12, 0.5);
  ctx.restore();

  // Driver name above the car, unrotated so it stays readable.
  ctx.save();
  ctx.translate(car.x, car.y - 26);
  ctx.font = 'bold 13px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.strokeText(car.name, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(car.name, 0, 0);
  ctx.restore();
}
