// race.js — laps, timing, positions and results.
// Each car carries a CONTINUOUS distance along the lap: it starts negative on
// the grid (behind the start line) and grows as the car moves. A lap counts
// only after the car has passed the 25/50/75% checkpoints AND crossed the
// finish line going forward — reversing across the line counts for nothing.
// Positions rank by continuous distance, so the field order is always honest.

import { nearestSampleIndex, normalAt, pointAtDistance } from './track.js';

export const TOTAL_LAPS = 3;

// Grid slots, front to back: distance behind the line and lateral offset.
const GRID_SLOTS = [
  { behind: -35, lateral: 30 },
  { behind: -75, lateral: -30 },
  { behind: -115, lateral: 30 },
  { behind: -155, lateral: -30 },
];

function mod(value, n) {
  return ((value % n) + n) % n;
}

/** Place the cars on the grid (player last) and build the race state. */
export function createRace(track, cars, playerCar) {
  const race = {
    track,
    cars,
    playerCar,
    time: 0,
    playerFinished: false,
    states: new Map(),
  };
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const slot = GRID_SLOTS[i];
    const p = pointAtDistance(track, track.lapLength + slot.behind);
    const n = normalAt(track, p.index);
    car.x = p.x + n.x * slot.lateral;
    car.y = p.y + n.y * slot.lateral;
    car.angle = p.angle;
    car.vx = 0;
    car.vy = 0;
    car.speed = 0;
    car.trackIndex = p.index;
    car.offTrack = false;
    car.drifting = false;
    car.prevRearLeft = null;
    car.prevRearRight = null;
    race.states.set(car, {
      dist: slot.behind,
      index: p.index,
      lap: 1,
      checkpoints: [false, false, false],
      lapStart: 0,
      lastLap: null,
      bestLap: null,
      finished: false,
      finishTime: null,
      position: i + 1,
    });
  }
  return race;
}

/** Reset the race to the grid (restart with R). */
export function resetRace(race) {
  const { track, cars, playerCar } = race;
  race.time = 0;
  race.playerFinished = false;
  race.states.clear();
  const fresh = createRace(track, cars, playerCar);
  race.states = fresh.states;
}

/** Continuous distance of a car (negative on the grid, grows past the line). */
export function distanceOf(race, car) {
  return race.states.get(car).dist;
}

export function stateOf(race, car) {
  return race.states.get(car);
}

/** One race step: advance every car's continuous distance, check checkpoints
 *  and the finish line, time laps, and rank positions. Call only while racing. */
export function stepRace(race, dt) {
  const { track, cars } = race;
  const L = track.lapLength;
  race.time += dt;
  for (const car of cars) {
    const s = race.states.get(car);
    if (s.finished) continue;
    const near = nearestSampleIndex(track, car.x, car.y, s.index);
    let dIndex = near.index - s.index;
    if (dIndex > track.count / 2) dIndex -= track.count;
    if (dIndex < -track.count / 2) dIndex += track.count;
    // A car's nearest sample can snap when it leaves the road; never credit
    // more progress than the car could have driven this step.
    const maxDelta = Math.abs(car.speed) * dt * 2 + 10;
    let delta = dIndex * track.spacing;
    if (delta > maxDelta) delta = maxDelta;
    if (delta < -maxDelta) delta = -maxDelta;

    const prevMod = mod(s.dist, L);
    s.dist += delta;
    const newMod = mod(s.dist, L);
    s.index = near.index;

    // Checkpoints, crossed going forward (a wrap can never cross one: they
    // sit at 25/50/75% and a wrap jumps from >85% to <15%).
    for (let k = 0; k < 3; k++) {
      const t = track.checkpoints[k];
      if (prevMod < t && newMod >= t) s.checkpoints[k] = true;
    }

    // Finish line, crossed going forward with every checkpoint behind us.
    if (prevMod > 0.85 * L && newMod < 0.15 * L) {
      if (s.checkpoints[0] && s.checkpoints[1] && s.checkpoints[2]) {
        const lapTime = race.time - s.lapStart;
        s.lastLap = lapTime;
        if (s.bestLap === null || lapTime < s.bestLap) s.bestLap = lapTime;
        s.lap += 1;
        s.lapStart = race.time;
        s.checkpoints = [false, false, false];
        if (s.lap > TOTAL_LAPS) {
          s.finished = true;
          s.finishTime = race.time;
          if (car === race.playerCar) race.playerFinished = true;
        }
      }
    }
  }
  // Positions rank by continuous distance.
  const ranked = [...cars].sort((a, b) => race.states.get(b).dist - race.states.get(a).dist);
  ranked.forEach((car, i) => { race.states.get(car).position = i + 1; });
}

/** Final standings: finishers by time first, then the rest by distance, DNF. */
export function buildResults(race) {
  const rows = race.cars.map((car) => {
    const s = race.states.get(car);
    return { car, state: s };
  });
  rows.sort((a, b) => {
    if (a.state.finished && b.state.finished) return a.state.finishTime - b.state.finishTime;
    if (a.state.finished) return -1;
    if (b.state.finished) return 1;
    return b.state.dist - a.state.dist;
  });
  return rows.map((row, i) => ({
    position: i + 1,
    car: row.car,
    finished: row.state.finished,
    totalTime: row.state.finished ? row.state.finishTime : null,
    bestLap: row.state.bestLap,
    lap: row.state.lap,
  }));
}

/** Format a time in seconds as M:SS.cc (or --:--.-- when null). */
export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.--';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
