// main.js — boot, input, the game loop and the world stepper.
//
// The world object owns the race state; stepWorld advances it one fixed step
// and is shared by the live game and the ?shot= scenes (shots.js), so a
// screenshot shows the same rules as the game the player drives.

import { SAMPLES, SAMPLE_COUNT, TRACK_LENGTH, TOTAL_LAPS, paintWorld, distanceAt } from './track.js';
import { makeCar, stepCar, collideCars } from './car.js';
import { makeAiDrivers, aiInput, autopilotInput } from './ai.js';
import { makeRace, startCountdown, updateLap, standings, noteLapEvent } from './race.js';
import { makeParticles, makeCamera, stepCamera, drawFrame, VIEW_W, VIEW_H } from './render.js';
import { makeAudio } from './audio.js';
import { stageShot } from './shots.js';

const AVG_SEG = TRACK_LENGTH / SAMPLE_COUNT;
const GRID_GAP_SAMPLES = 18; // grid slots, in samples behind the line

const canvas = document.getElementById('game');
const g = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || 7);

// --- world ------------------------------------------------------------------

const worldCanvas = paintWorld(seed);
const particles = makeParticles();
const camera = makeCamera();
const audio = makeAudio();
const skills = makeAiDrivers();

function gridSlot(i) {
  // i = 0 is pole, i = 3 is last. Slots sit behind the line, alternating sides.
  const index = (SAMPLE_COUNT - 24 - i * GRID_GAP_SAMPLES + SAMPLE_COUNT) % SAMPLE_COUNT;
  const s = SAMPLES[index];
  const side = i % 2 === 0 ? -1 : 1;
  const nx = Math.cos(s.angle + Math.PI / 2);
  const ny = Math.sin(s.angle + Math.PI / 2);
  return {
    x: s.x + nx * side * 34,
    y: s.y + ny * side * 34,
    angle: s.angle,
    sample: index,
    dist: -(24 + i * GRID_GAP_SAMPLES) * AVG_SEG,
  };
}

function makeCars() {
  const player = makeCar({ ...gridSlot(3), color: '#ffd23e', name: 'YOU', isPlayer: true });
  const cars = [player];
  skills.forEach((skill, i) => {
    const slot = gridSlot(i);
    cars.push(makeCar({ ...slot, color: skill.color, name: skill.name }));
  });
  return cars;
}

const race = makeRace(makeCars());

const world = {
  race,
  cars: race.cars,
  standings: () => standings(race.cars),

  resetGrid() {
    const cars = makeCars();
    race.cars = cars;
    this.cars = cars;
    race.state = 'title';
    race.raceTime = 0;
    race.message = null;
    race.results = null;
    particles.skids.length = 0;
    particles.dust.length = 0;
    camera.x = cars[0].x;
    camera.y = cars[0].y;
  },

  /** Teleport a car to just before the line on its final lap (finish shot). */
  placeNearFinish(car) {
    const index = SAMPLE_COUNT - 6;
    const s = SAMPLES[index];
    car.x = s.x;
    car.y = s.y;
    car.angle = s.angle;
    car.sample = index;
    car.prevSample = index;
    car.lap = TOTAL_LAPS - 1;
    car.checkpoints = [true, true, true];
    car.dist = (TOTAL_LAPS - 1) * TRACK_LENGTH + distanceAt(index);
    car.lapStart = race.raceTime - 68;
    car.speed = 190;
  },

  /**
   * Advance the world one step. In shot mode `autopilot` drives every car;
   * `holdLights` freezes the countdown (the start shot keeps the lights red).
   */
  stepWorld(dt, autopilot = false, holdLights = false) {
    if (race.state === 'countdown') {
      if (!holdLights) {
        race.countdown -= dt;
        if (race.countdown <= 0) {
          race.state = 'racing';
          race.message = 'GO!';
          race.messageUntil = race.raceTime + 1.2;
        }
      }
      return;
    }
    if (race.state !== 'racing') return;
    race.raceTime += dt;

    for (const car of race.cars) {
      if (car.finished) continue;
      let input;
      if (autopilot) input = autopilotInput(car, dt);
      else if (car.isPlayer) input = readKeys();
      else {
        const skill = skills[race.cars.indexOf(car) - 1];
        input = aiInput(car, skill, race.cars[0].dist, Math.random, dt);
      }
      stepCar(car, input, dt, particles);
      // Continuous lap distance from the centreline samples travelled.
      let delta = car.sample - (car.prevSample ?? car.sample);
      if (delta > SAMPLE_COUNT / 2) delta -= SAMPLE_COUNT;
      if (delta < -SAMPLE_COUNT / 2) delta += SAMPLE_COUNT;
      car.dist += delta * AVG_SEG;
      car.prevSample = car.sample;
      const event = updateLap(car, race);
      if (event) noteLapEvent(race, car, event);
    }

    // Bumper-to-bumper collisions, every pair once.
    for (let i = 0; i < race.cars.length; i += 1) {
      for (let j = i + 1; j < race.cars.length; j += 1) {
        collideCars(race.cars[i], race.cars[j]);
      }
    }

    const player = race.cars[0];
    if (player.finished && race.state === 'racing') {
      race.state = 'finished';
      race.results = standings(race.cars);
    }
    particles.step(dt);
    stepCamera(camera, player, dt);
  },
};

// --- input ------------------------------------------------------------------

const keys = new Set();

function readKeys() {
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  const brake = keys.has('Space');
  let throttle = 0;
  if (up) throttle = 1;
  else if (down || brake) throttle = -1;
  const steer = (left ? -1 : 0) + (right ? 1 : 0);
  return { throttle, steer };
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  audio.start();
  if (e.code === 'Enter' || e.code === 'Space') {
    if (race.state === 'title') startCountdown(race);
  }
  if (e.code === 'KeyR') {
    world.resetGrid();
  }
  if (e.code === 'KeyM') audio.toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', () => {
  audio.start();
  if (race.state === 'title') startCountdown(race);
});

// --- boot -------------------------------------------------------------------

world.resetGrid();
if (shotName) {
  stageShot(shotName, world);
  // Frozen scene: render it once a frame, never advance it.
  const renderOnly = () => {
    drawFrame(g, race, worldCanvas, camera, particles, race.raceTime);
    requestAnimationFrame(renderOnly);
  };
  renderOnly();
} else {
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000));
    last = now;
    world.stepWorld(dt);
    const player = race.cars[0];
    audio.update(player.speed, player.skid, race.state === 'racing');
    drawFrame(g, race, worldCanvas, camera, particles, race.raceTime);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
