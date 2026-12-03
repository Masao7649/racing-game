// shots.js — deterministic ?shot= scenes for screenshots.
// Each scene freezes the game at a chosen moment (the frame keeps rendering
// but never advances): the grid with the start lights, mid-race action after
// 30 seconds of autopilot racing, and the results screen once the player
// finishes. The same seed always gives the same frame.

import { setFixedCamera } from './render.js';
import { buildResults } from './race.js';
import { pointAtDistance, normalAt } from './track.js';

export function getShotParams() {
  const params = new URLSearchParams(location.search);
  const seed = Number.parseInt(params.get('seed') || '1', 10) || 1;
  return { shot: params.get('shot'), seed };
}

/** Run the world forward `seconds` at a fixed step, stopping early if the
 *  player finishes. `stepWorld` is the game's fixed-step function. */
function simulateSeconds(game, seconds, stepWorld) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    if (game.phase === 'finished') break;
    stepWorld(game, 1 / 60);
  }
}

/** The finish-scene fallback: if the player still hasn't finished after a
 *  long simulation, put them just before the line on the final lap with all
 *  checkpoints passed and roll forward until they cross it. */
function teleportPlayerToFinalStraight(game, stepWorld) {
  const { track, race, player } = game;
  const s = race.states.get(player);
  const L = track.lapLength;
  s.lap = 3;
  s.dist = 3 * L - 40;
  s.checkpoints = [true, true, true];
  s.lapStart = race.time - 45;
  const p = pointAtDistance(track, s.dist);
  const n = normalAt(track, p.index);
  player.x = p.x + n.x * 20;
  player.y = p.y + n.y * 20;
  player.angle = p.angle;
  player.vx = Math.cos(p.angle) * 180;
  player.vy = Math.sin(p.angle) * 180;
  player.speed = 180;
  player.trackIndex = p.index;
  for (let i = 0; i < 600 && game.phase !== 'finished'; i++) stepWorld(game, 1 / 60);
}

/** Configure a shot scene. `stepWorld` is supplied by main.js (no import
 *  cycle). After this returns the game is frozen: it renders, never advances. */
export function setupShotScene(game, shot, stepWorld) {
  if (shot === 'start') {
    // The grid under the start lights, the whole circuit in view so the
    // track's shape reads at a glance, countdown frozen at 3.
    game.phase = 'countdown';
    game.countdownT = 3.0;
    setFixedCamera(game.renderer, 1800, 1200, 0.33);
  } else if (shot === 'play') {
    // Thirty seconds of autopilot racing, frozen mid-race, camera on the player.
    game.phase = 'racing';
    game.autopilotAll = true;
    game.renderer.camera.mode = 'follow';
    simulateSeconds(game, 30, stepWorld);
    game.renderer.camera.x = game.player.x;
    game.renderer.camera.y = game.player.y;
    game.renderer.camera.zoom = 0.6;
  } else if (shot === 'finish') {
    // Autopilot until the PLAYER finishes, then the results screen over a
    // wide view of the circuit.
    game.phase = 'racing';
    game.autopilotAll = true;
    game.renderer.camera.mode = 'follow';
    simulateSeconds(game, 150, stepWorld);
    if (!game.race.playerFinished) teleportPlayerToFinalStraight(game, stepWorld);
    if (game.phase !== 'finished') {
      game.phase = 'finished';
      game.results = buildResults(game.race);
    }
    setFixedCamera(game.renderer, 1800, 1200, 0.33);
  }
  game.frozen = true;
}
