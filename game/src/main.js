// main.js — boot, input, game loop, and the world stepper shared by live
// play and the ?shot= scenes.
// Flow: title screen → 3-2-1 countdown with start lights → 3 laps → results.
// R restarts, M mutes, Enter or click starts. Everything runs on a fixed
// 1/60s step so live play and the screenshot simulations behave identically.

import { buildTrack } from './track.js';
import { TOP_SPEED, createCar, resolveCarCollisions, stepCarPhysics } from './car.js';
import { createDrivers, driveAi } from './ai.js';
import { buildResults, createRace, resetRace, stepRace } from './race.js';
import {
  CANVAS_HEIGHT, CANVAS_WIDTH, createRenderer, drawGameFrame,
  makeEffects, updateCamera, updateParticles,
} from './render.js';
import { createAudio } from './audio.js';
import { getShotParams, setupShotScene } from './shots.js';

const STEP = 1 / 60;

// The field, front to back on the grid. The player starts last.
const FIELD = [
  { id: 'mia', name: 'MIA', color: '#e5484d', accent: '#ffffff', number: 44, isPlayer: false },
  { id: 'leo', name: 'LEO', color: '#3b82f6', accent: '#ffffff', number: 16, isPlayer: false },
  { id: 'nova', name: 'NOVA', color: '#22c55e', accent: '#ffffff', number: 63, isPlayer: false },
  { id: 'you', name: 'YOU', color: '#ffd23e', accent: '#1c2733', number: 7, isPlayer: true },
];

function readPlayerInput(game) {
  const k = game.keys;
  return {
    up: !!(k.ArrowUp || k.KeyW),
    down: !!(k.ArrowDown || k.KeyS),
    brake: !!k.Space,
    steer: (k.ArrowLeft || k.KeyA ? -1 : 0) + (k.ArrowRight || k.KeyD ? 1 : 0),
  };
}

/** One fixed step of the world. Used by the live loop and by the shot scenes. */
export function stepWorld(game, dt) {
  if (game.phase === 'title' || game.phase === 'finished') return;
  if (game.phase === 'countdown') {
    game.countdownT -= dt;
    if (game.countdownT <= 0) {
      game.countdownT = 0;
      game.phase = 'racing';
    }
    return;
  }
  const { cars, drivers, race, track } = game;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    const input = (game.autopilotAll || !car.isPlayer)
      ? driveAi(drivers[i], car, track, race, dt, cars)
      : readPlayerInput(game);
    stepCarPhysics(car, input, dt, track, game.effects);
  }
  resolveCarCollisions(cars);
  stepRace(race, dt);
  updateParticles(game.renderer, dt);
  updateCamera(game.renderer, game.player, dt);
  game.audio.update(
    Math.min(1, Math.abs(game.player.speed) / TOP_SPEED),
    game.player.drifting,
    true,
  );
  if (race.playerFinished) {
    game.phase = 'finished';
    game.results = buildResults(race);
  }
}

function startRace(game) {
  game.audio.ensure();
  game.phase = 'countdown';
  game.countdownT = 3;
  const cam = game.renderer.camera;
  cam.mode = 'follow';
  cam.x = game.player.x;
  cam.y = game.player.y;
  cam.zoom = 0.6;
}

function restartRace(game) {
  resetRace(game.race);
  game.results = null;
  game.autopilotAll = false;
  startRace(game);
}

function buildGame(seed) {
  const track = buildTrack();
  const cars = FIELD.map((spec) => createCar(spec));
  const player = cars.find((car) => car.isPlayer);
  const drivers = createDrivers(cars);
  const race = createRace(track, cars, player);
  const canvas = document.getElementById('game');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const renderer = createRenderer(canvas, track, seed);
  const game = {
    track,
    cars,
    player,
    drivers,
    race,
    renderer,
    audio: createAudio(),
    effects: makeEffects(renderer),
    phase: 'title',
    countdownT: 3,
    keys: {},
    frozen: false,
    autopilotAll: false,
    results: null,
    seed,
  };
  // Title screen: a wide view of the whole circuit behind the title.
  renderer.camera.mode = 'fixed';
  renderer.camera.x = 1800;
  renderer.camera.y = 1200;
  renderer.camera.zoom = 0.33;
  return game;
}

function bindInput(game) {
  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
    game.keys[event.code] = true;
    if (event.code === 'KeyM') {
      game.audio.setMuted(!game.audio.isMuted());
    }
    if (event.repeat) return;
    if (event.code === 'Enter' || event.code === 'Space') {
      if (game.phase === 'title') startRace(game);
      else if (game.phase === 'finished') restartRace(game);
    }
    if (event.code === 'KeyR' && game.phase !== 'title') restartRace(game);
  });
  window.addEventListener('keyup', (event) => {
    game.keys[event.code] = false;
  });
  window.addEventListener('blur', () => { game.keys = {}; });
  const canvas = game.renderer.canvas;
  canvas.addEventListener('click', () => {
    if (game.phase === 'title') startRace(game);
    else if (game.phase === 'finished') restartRace(game);
  });
}

function runLoop(game) {
  let last = performance.now();
  let accumulator = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (!game.frozen) {
      accumulator += elapsed;
      let steps = 0;
      while (accumulator >= STEP && steps < 4) {
        stepWorld(game, STEP);
        accumulator -= STEP;
        steps++;
      }
      if (steps === 4) accumulator = 0;
    }
    drawGameFrame(game.renderer, game);
  }
  requestAnimationFrame(frame);
}

function boot() {
  const { shot, seed } = getShotParams();
  const game = buildGame(seed);
  bindInput(game);
  if (shot) setupShotScene(game, shot, stepWorld);
  runLoop(game);
}

boot();
