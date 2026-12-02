// race.js — laps, timing, positions and results.
//
// A lap counts only after the car has passed the 25/50/75% checkpoints, so
// reversing across the start line (or cutting the course) can't fake a lap.
// Positions rank on continuous lap distance: completed laps, then metres.

import { TRACK_LENGTH, CHECKPOINTS, TOTAL_LAPS } from './track.js';

/** Fresh race state for a set of cars (player first). */
export function makeRace(cars) {
  return {
    cars,
    state: 'title', // title | countdown | racing | finished
    countdown: 0,
    raceTime: 0,
    results: null,
    message: null, // banner text + expiry, e.g. FINAL LAP
    messageUntil: 0,
  };
}

export function startCountdown(race, seconds = 3) {
  race.state = 'countdown';
  race.countdown = seconds;
  race.raceTime = 0;
  race.results = null;
  for (const car of race.cars) {
    car.dist = 0;
    car.lap = 0;
    car.checkpoints = [false, false, false];
    car.lapTimes = [];
    car.bestLap = null;
    car.finished = false;
    car.finishTime = null;
    car.speed = 0;
    car.drift = 0;
  }
}

/** Advance one car's lap logic from its continuous distance. Returns 'lap' | 'finish' | null. */
export function updateLap(car, race) {
  const lapBase = car.lap * TRACK_LENGTH;
  // Checkpoints: passed when the car has covered that fraction of this lap.
  for (let i = 0; i < CHECKPOINTS.length; i += 1) {
    if (car.dist >= lapBase + CHECKPOINTS[i]) car.checkpoints[i] = true;
    else if (car.dist < lapBase + CHECKPOINTS[i] - 30) car.checkpoints[i] = false;
  }
  // Crossed the line with every checkpoint in hand: a lap is done.
  if (car.dist >= lapBase + TRACK_LENGTH && car.checkpoints.every(Boolean)) {
    const lapTime = race.raceTime - (car.lapStart ?? 0);
    car.lapTimes.push(lapTime);
    if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lap += 1;
    car.lapStart = race.raceTime;
    car.checkpoints = [false, false, false];
    // dist stays continuous (it already includes every completed lap), so the
    // next lap's thresholds are simply one TRACK_LENGTH further on.
    if (car.lap >= TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = race.raceTime;
      return 'finish';
    }
    return 'lap';
  }
  return null;
}

/** 1-based position of `car` among all cars, by continuous lap distance. */
export function positionOf(car, cars) {
  let pos = 1;
  for (const other of cars) {
    if (other !== car && other.dist > car.dist) pos += 1;
  }
  return pos;
}

/** All cars sorted for the results screen (finishers first, then by distance). */
export function standings(cars) {
  const score = (c) => (c.finished ? 1e9 - (c.finishTime ?? 0) : c.dist);
  return [...cars].sort((a, b) => score(b) - score(a));
}

/** "1:23.45" from seconds. */
export function formatTime(t) {
  if (t === null || t === undefined || !Number.isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Final-lap / finish banners, set once per event. */
export function noteLapEvent(race, car, event) {
  if (!car.isPlayer) return;
  if (event === 'lap' && car.lap === TOTAL_LAPS - 1) {
    race.message = 'FINAL LAP';
    race.messageUntil = race.raceTime + 2.5;
  }
  if (event === 'finish') {
    race.message = 'FINISH!';
    race.messageUntil = race.raceTime + 3;
  }
}
