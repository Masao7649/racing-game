// shots.js — deterministic screenshot scenes behind ?shot=start|play|finish.
//
// Each scene plays the real rules forward from a fresh grid for a fixed number
// of steps, with the autopilot driving every car (including the player's), so
// the frame is what a short real race looks like and the same seed always
// gives the same frame. The scene freezes the world: the main loop renders
// it but never advances it.

import { autopilotInput } from './ai.js';

const STEP = 1 / 60;
const START_HOLD_SECONDS = 0.6; // lights still red on the grid
const PLAY_SECONDS = 30;
const FINISH_SECONDS = 150; // long enough for the leader to reach the line

/**
 * Stage the named scene on a fresh `world` ({ race, cars, stepWorld }) and
 * return the race state to draw. Unknown names stage the start scene.
 */
export function stageShot(name, world) {
  const { race } = world;
  if (name === 'play') {
    world.resetGrid();
    race.state = 'racing';
    race.raceTime = 0;
    for (const car of race.cars) car.lapStart = 0;
    for (let i = 0; i < PLAY_SECONDS / STEP; i += 1) world.stepWorld(STEP, true);
    return;
  }
  if (name === 'finish') {
    world.resetGrid();
    race.state = 'racing';
    race.raceTime = 0;
    for (const car of race.cars) car.lapStart = 0;
    // Drive until the PLAYER finishes, then freeze on the results screen.
    // (The fastest AI usually finishes first; the shot is about your finish.)
    for (let i = 0; i < FINISH_SECONDS / STEP; i += 1) {
      world.stepWorld(STEP, true);
      if (race.cars[0].finished) break;
    }
    // If the player still hasn't finished (a slow seed), put them on the line:
    // last lap, 40 metres out, and roll forward until the flag drops.
    if (!race.cars[0].finished) {
      const p = race.cars[0];
      world.placeNearFinish(p);
      for (let i = 0; i < 12 / STEP; i += 1) {
        world.stepWorld(STEP, true);
        if (p.finished) break;
      }
    }
    if (race.state !== 'finished') {
      race.state = 'finished';
      race.results = world.standings();
    }
    return;
  }
  // Default: the start — cars on the grid, lights counting down.
  world.resetGrid();
  race.state = 'countdown';
  race.countdown = 3;
  race.raceTime = 0;
  for (let i = 0; i < START_HOLD_SECONDS / STEP; i += 1) world.stepWorld(STEP, true, true);
  race.countdown = 3; // hold the lights at 3 for the shot
}

/** One autopilot step for a car (used by the world stepper in shot mode). */
export function autopilotStep(car, dt) {
  return autopilotInput(car, dt);
}
