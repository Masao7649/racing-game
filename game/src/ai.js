// ai.js — the three AI drivers: follow the centreline, brake for corners.
//
// Each AI car aims at a point a little way up the road, steers toward it, and
// picks a target speed from how twisty the road ahead is. A per-car skill and a
// wandering lateral offset keep them from driving in a perfect train, and a
// touch of rubber-banding keeps the race honest without ever gifting a win.

import { SAMPLES, SAMPLE_COUNT, pointAhead } from './track.js';

const SKILLS = [
  { name: 'MIA', color: '#e33f2f', topSpeed: 205, lateral: -34, aggression: 0.95 },
  { name: 'LEO', color: '#2f7fe3', topSpeed: 195, lateral: 26, aggression: 0.85 },
  { name: 'NOVA', color: '#2fbf5a', topSpeed: 185, lateral: 44, aggression: 0.78 },
];

export function makeAiDrivers() {
  return SKILLS.map((s) => ({ ...s }));
}

/**
 * Steering + throttle for one AI car this frame. `car` is the AI's car object,
 * `playerDist` the player's continuous lap distance (for rubber-banding).
 */
export function aiInput(car, skill, playerDist, rng, dt) {
  const speed = Math.abs(car.speed);
  // Look further ahead the faster we go.
  const lookAhead = 90 + speed * 0.45;
  const target = pointAhead(car.sample, lookAhead);

  // The target point slides sideways by this car's lane offset, which wanders
  // slowly so the car doesn't sit on the racing line forever.
  const lateral = skill.lateral + Math.sin(car.dist * 0.004 + skill.topSpeed) * 18;
  const nx = Math.cos(target.angle + Math.PI / 2);
  const ny = Math.sin(target.angle + Math.PI / 2);
  const tx = target.x + nx * lateral;
  const ty = target.y + ny * lateral;

  // Steer toward the target: angle difference, clamped to full lock.
  const want = Math.atan2(ty - car.y, tx - car.x);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, diff * 2.2));

  // Target speed: slow for twisty road ahead, flat out on the straights.
  const ahead = SAMPLES[(car.sample + Math.floor(lookAhead / 9)) % SAMPLE_COUNT];
  const curve = ahead.curve;
  let targetSpeed = skill.topSpeed * skill.aggression;
  if (curve > 0.9) targetSpeed = 105;
  else if (curve > 0.55) targetSpeed = 140;
  else if (curve > 0.3) targetSpeed = 170;

  // Rubber-band: a car far behind the player gets a little extra pace, a car
  // far ahead eases off, so the pack never strings out into a procession.
  const gap = playerDist - car.dist;
  if (gap > 400) targetSpeed *= 1.08;
  else if (gap < -400) targetSpeed *= 0.94;

  // Throttle or brake toward the target speed; never reverse.
  let throttle = 0;
  if (speed < targetSpeed) throttle = 1;
  else if (speed > targetSpeed + 40) throttle = -0.7;
  // A hard corner while fast: brake earlier rather than drift wide.
  if (curve > 0.9 && speed > 145) throttle = -1;

  return { throttle, steer };
}

/** The same driver, used to steer the player's car in screenshot scenes. */
export function autopilotInput(car, dt) {
  const skill = { name: 'AUTO', color: car.color, topSpeed: 195, lateral: 0, aggression: 0.9 };
  return aiInput(car, skill, car.dist, Math.random, dt);
}
