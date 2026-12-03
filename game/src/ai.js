// ai.js — AI drivers.
// Each AI steers toward a lookahead point on the centreline (with a slowly
// wandering lane offset so the cars don't run in a train), brakes for corners
// by how twisty the road ahead is, and rubber-bands gently to the player so
// the field stays close for a whole race. The same driver also autopilots the
// player's car for the deterministic ?shot= scenes.

import { headingChangeAhead, normalAt, tangentAngleAt } from './track.js';
import { distanceOf } from './race.js';

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/** Make a driver for a car. `skill` scales target speed (0.97–1.03);
 *  `phase` staggers the lane wander so each car picks its own line, and
 *  `baseLane` is the car's preferred side of the road. */
export function createAiDriver(car, skill, phase, baseLane) {
  return { car, skill, phase, baseLane: baseLane || 0, lane: 0, time: 0 };
}

/** Target speed from how twisty the road ahead is: flat out on straights,
 *  a lift for sweepers, hard braking for hairpins. */
export function targetSpeedForCorner(track, index, skill) {
  const turn = headingChangeAhead(track, index, 170);
  let speed;
  if (turn > 1.1) speed = 68;
  else if (turn > 0.65) speed = 108;
  else if (turn > 0.35) speed = 148;
  else speed = 198;
  return speed * skill;
}

/** Drive one step. Returns { up, down, brake, steer } for stepCarPhysics.
 *  `race` supplies the continuous distances for rubber-banding (optional);
 *  `cars` lets the driver see traffic ahead and avoid sitting on a bumper. */
export function driveAi(driver, car, track, race, dt, cars) {
  driver.time += dt;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);

  // The car ahead, if any: close, in front of us, and in our path.
  let ahead = null;
  if (cars) {
    for (const other of cars) {
      if (other === car) continue;
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const d = Math.hypot(dx, dy);
      if (d > 85 || d === 0) continue;
      const forward = (dx * fx + dy * fy) / d;
      if (forward < 0.55) continue;
      // Lateral offset of the other car: + means on our left.
      const lateral = dx * -fy + dy * fx;
      if (!ahead || d < ahead.d) ahead = { other, d, lateral };
    }
  }

  // Lane: our preferred side, wandering slowly — or the opposite side of a
  // car we are about to run into, so we go around it instead of pushing it.
  let targetLane = driver.baseLane + Math.sin(driver.time * 0.12 + driver.phase) * 18;
  if (ahead) targetLane = -Math.sign(ahead.lateral || 1) * 34;
  driver.lane += (targetLane - driver.lane) * Math.min(1, dt * 0.5);

  const idx = car.trackIndex;
  const lookahead = 90 + Math.abs(car.speed) * 0.9;
  const targetIndex = (idx + Math.round(lookahead / track.spacing)) % track.count;
  const point = track.samples[targetIndex];
  const n = normalAt(track, targetIndex);
  const tx = point.x + n.x * driver.lane;
  const ty = point.y + n.y * driver.lane;

  const desired = Math.atan2(ty - car.y, tx - car.x);
  const diff = wrapAngle(desired - car.angle);
  const steer = clamp(diff * 2.2, -1, 1);

  let targetSpeed = targetSpeedForCorner(track, idx, driver.skill);

  // Rubber-banding: a car far behind the player gets a little extra pace,
  // one far ahead eases off. Keeps the field close without feeling rigged.
  if (race && race.playerCar && race.playerCar !== car) {
    const playerDist = distanceOf(race, race.playerCar);
    const myDist = distanceOf(race, car);
    if (playerDist - myDist > 300) targetSpeed *= 1.07;
    else if (myDist - playerDist > 300) targetSpeed *= 0.95;
  }

  const input = { up: false, down: false, brake: false, steer };
  if (Math.abs(diff) > 1.5 && Math.abs(car.speed) < 8) {
    // Facing the wrong way at a crawl: reverse out of it.
    input.down = true;
  } else if (ahead && car.speed > ahead.other.speed + 5) {
    // Lift off rather than drive into the car ahead.
    input.brake = car.speed > ahead.other.speed + 25;
  } else if (car.speed < targetSpeed) {
    input.up = true;
  } else if (car.speed > targetSpeed + 12) {
    input.brake = true;
  }
  return input;
}

/** Build the four drivers (three AI rivals plus an autopilot for the player,
 *  used by the ?shot= scenes). Order matches the grid: MIA, LEO, NOVA, YOU. */
export function createDrivers(cars) {
  const skills = [1.03, 1.0, 0.97, 1.0];
  const phases = [0.4, 2.1, 4.0, 5.5];
  const baseLanes = [18, -18, 8, -8];
  return cars.map((car, i) => createAiDriver(car, skills[i], phases[i], baseLanes[i]));
}
