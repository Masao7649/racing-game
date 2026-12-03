// render.js — camera, particles, HUD, minimap and screens.
// The static world is painted once to an offscreen canvas (track.js) and
// blitted each frame; cars, skid marks, dust and the whole interface are
// drawn on top. The HUD is drawn on the canvas itself so screenshots capture it.

import { WORLD_HEIGHT, WORLD_WIDTH, mulberry32, paintWorldCanvas } from './track.js';
import { drawCar } from './car.js';
import { formatTime } from './race.js';

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

const MAX_SKIDS = 500;
const MAX_DUST = 220;

/** Make a renderer for a canvas: paints the world once, owns the camera and
 *  the particle stores (skid marks, dust puffs). */
export function createRenderer(canvas, track, seed) {
  const renderer = {
    canvas,
    ctx: canvas.getContext('2d'),
    worldCanvas: paintWorldCanvas(track, seed),
    random: mulberry32(seed + 77),
    skids: [],
    dust: [],
    camera: { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 0.6, mode: 'follow' },
  };
  return renderer;
}

/** Particle effects, called from car physics (or a stub headlessly). */
export function makeEffects(renderer) {
  return {
    addSkidMark(x1, y1, x2, y2) {
      renderer.skids.push({ x1, y1, x2, y2, life: 1 });
      if (renderer.skids.length > MAX_SKIDS) renderer.skids.splice(0, renderer.skids.length - MAX_SKIDS);
    },
    addDust(x, y, onSand) {
      const r = renderer.random;
      renderer.dust.push({
        x: x + (r() - 0.5) * 14,
        y: y + (r() - 0.5) * 14,
        radius: 6 + r() * 8,
        life: 1,
        onSand,
      });
      if (renderer.dust.length > MAX_DUST) renderer.dust.splice(0, renderer.dust.length - MAX_DUST);
    },
  };
}

export function updateParticles(renderer, dt) {
  for (const s of renderer.skids) s.life -= dt * 0.12;
  renderer.skids = renderer.skids.filter((s) => s.life > 0);
  for (const d of renderer.dust) {
    d.life -= dt * 1.4;
    d.radius += dt * 22;
  }
  renderer.dust = renderer.dust.filter((d) => d.life > 0);
}

/** Follow the player smoothly; fixed mode holds a set camera (shot scenes). */
export function updateCamera(renderer, player, dt) {
  const cam = renderer.camera;
  if (cam.mode === 'fixed') return;
  const targetZoom = 0.6;
  const k = 1 - Math.exp(-3.5 * dt);
  cam.x += (player.x - cam.x) * k;
  cam.y += (player.y - cam.y) * k;
  cam.zoom += (targetZoom - cam.zoom) * k;
}

/** Set a fixed camera (used by the ?shot=start scene). */
export function setFixedCamera(renderer, x, y, zoom) {
  renderer.camera.mode = 'fixed';
  renderer.camera.x = x;
  renderer.camera.y = y;
  renderer.camera.zoom = zoom;
}

function drawSkidsAndDust(ctx, renderer) {
  ctx.lineCap = 'round';
  for (const s of renderer.skids) {
    ctx.strokeStyle = `rgba(20,20,20,${0.5 * s.life})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  for (const d of renderer.dust) {
    ctx.fillStyle = d.onSand
      ? `rgba(232,210,154,${0.55 * d.life})`
      : `rgba(160,150,120,${0.45 * d.life})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10,14,20,0.72)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHud(ctx, game) {
  const { race, player } = game;
  const s = race.states.get(player);
  const kmh = Math.round(Math.abs(player.speed) * 0.95);

  // Top-left: lap, position, time, best lap.
  panel(ctx, 16, 16, 218, 108);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText(`LAP ${Math.min(s.lap, 3)}/3`, 30, 46);
  ctx.fillStyle = '#ffd23e';
  ctx.fillText(`POS ${s.position}/4`, 132, 46);
  ctx.fillStyle = '#d7dee8';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.fillText(`TIME  ${formatTime(race.time)}`, 30, 78);
  ctx.fillText(`BEST  ${formatTime(s.bestLap)}`, 30, 104);

  // Top-right: speed and a speed bar.
  panel(ctx, CANVAS_WIDTH - 236, 16, 220, 96);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.fillText(String(kmh), CANVAS_WIDTH - 66, 70);
  ctx.font = 'bold 16px Arial, sans-serif';
  ctx.fillStyle = '#d7dee8';
  ctx.fillText('km/h', CANVAS_WIDTH - 28, 70);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(CANVAS_WIDTH - 220, 88, 188, 10);
  ctx.fillStyle = player.onBoost ? '#22d3ee' : '#ffd23e';
  ctx.fillRect(CANVAS_WIDTH - 220, 88, 188 * Math.min(1, kmh / 210), 10);
  if (player.onBoost) {
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BOOST', CANVAS_WIDTH - 126, 34);
  }

  // Bottom-left: controls hint.
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('Arrows / WASD drive · Space brake · R restart · M mute', 18, CANVAS_HEIGHT - 18);

  drawMinimap(ctx, game);
}

function drawMinimap(ctx, game) {
  const { track, cars, race } = game;
  const boxW = 250;
  const boxH = 168;
  const x0 = CANVAS_WIDTH - boxW - 16;
  const y0 = CANVAS_HEIGHT - boxH - 16;
  panel(ctx, x0, y0, boxW, boxH);
  const scale = Math.min((boxW - 24) / WORLD_WIDTH, (boxH - 24) / WORLD_HEIGHT);
  const ox = x0 + (boxW - WORLD_WIDTH * scale) / 2;
  const oy = y0 + (boxH - WORLD_HEIGHT * scale) / 2;
  const toMap = (x, y) => [ox + x * scale, oy + y * scale];

  ctx.strokeStyle = '#8b95a1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= track.count; i += 4) {
    const s = track.samples[i % track.count];
    const [mx, my] = toMap(s.x, s.y);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.closePath();
  ctx.stroke();
  // Finish marker on the minimap.
  const [fx, fy] = toMap(track.samples[0].x, track.samples[0].y);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(fx - 5, fy - 5, 10, 10);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 1;
  ctx.strokeRect(fx - 5, fy - 5, 10, 10);
  // One dot per car; the player gets a ring.
  for (const car of cars) {
    const [mx, my] = toMap(car.x, car.y);
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(mx, my, car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#d7dee8';
  ctx.font = 'bold 12px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SUNSET COAST GP', x0 + 10, y0 + 16);
}

function drawCountdown(ctx, game) {
  const t = game.countdownT;
  const cx = CANVAS_WIDTH / 2;
  // Three start lights: they light up 3 → 2 → 1, then go green.
  const lit = t > 0 ? 4 - Math.ceil(t) : 0;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lit ? '#ff2e2e' : '#3a1111';
    ctx.beginPath();
    ctx.arc(cx - 56 + i * 56, 118, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.font = 'bold 92px Arial, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  const label = t > 0 ? String(Math.ceil(t)) : 'GO!';
  ctx.strokeText(label, cx, 250);
  ctx.fillStyle = t > 0 ? '#ffffff' : '#34d399';
  ctx.fillText(label, cx, 250);
}

function drawBanner(ctx, text, subtext) {
  const cx = CANVAS_WIDTH / 2;
  ctx.textAlign = 'center';
  ctx.font = 'bold 64px Arial, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.strokeText(text, cx, 150);
  ctx.fillStyle = '#ffd23e';
  ctx.fillText(text, cx, 150);
  if (subtext) {
    ctx.font = 'bold 24px Arial, sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeText(subtext, cx, 190);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(subtext, cx, 190);
  }
}

function drawTitleScreen(ctx) {
  ctx.fillStyle = 'rgba(8,12,18,0.62)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 84px Arial, sans-serif';
  ctx.fillText('SUNSET COAST', CANVAS_WIDTH / 2, 240);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 56px Arial, sans-serif';
  ctx.fillText('GRAND PRIX', CANVAS_WIDTH / 2, 310);
  ctx.fillStyle = '#d7dee8';
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillText('4 open-wheelers · 3 laps · one coastal circuit', CANVAS_WIDTH / 2, 360);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText('Press ENTER or click to start', CANVAS_WIDTH / 2, 440);
  ctx.fillStyle = '#aeb8c4';
  ctx.font = '19px Arial, sans-serif';
  ctx.fillText('Arrows / WASD — drive    Space — brake    R — restart    M — mute', CANVAS_WIDTH / 2, 490);
  ctx.fillText('Watch the kerbs, ride the cyan boost pads, mind the hairpin.', CANVAS_WIDTH / 2, 522);
}

function drawResultsScreen(ctx, game) {
  const { results } = game;
  ctx.fillStyle = 'rgba(8,12,18,0.68)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  const w = 620;
  const h = 120 + results.length * 52;
  const x = (CANVAS_WIDTH - w) / 2;
  const y = (CANVAS_HEIGHT - h) / 2;
  panel(ctx, x, y, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 44px Arial, sans-serif';
  ctx.fillText('RACE COMPLETE', CANVAS_WIDTH / 2, y + 62);
  ctx.textAlign = 'left';
  ctx.font = 'bold 24px Arial, sans-serif';
  results.forEach((row, i) => {
    const ry = y + 108 + i * 52;
    ctx.fillStyle = row.car.isPlayer ? '#ffd23e' : '#ffffff';
    ctx.fillText(`${row.position}.`, x + 36, ry);
    ctx.fillText(row.car.name, x + 90, ry);
    ctx.textAlign = 'right';
    if (row.finished) {
      ctx.fillStyle = '#d7dee8';
      ctx.fillText(formatTime(row.totalTime), x + w - 190, ry);
      ctx.fillText(`best ${formatTime(row.bestLap)}`, x + w - 36, ry);
    } else {
      ctx.fillStyle = '#f87171';
      ctx.fillText('DNF', x + w - 36, ry);
    }
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#aeb8c4';
  ctx.font = '19px Arial, sans-serif';
  ctx.fillText('Press R to race again', CANVAS_WIDTH / 2, y + h - 24);
}

/** Draw one frame: world, particles, cars, HUD, and the screen for the
 *  current phase (title / countdown / banners / results). */
export function drawGameFrame(renderer, game) {
  const { ctx, camera } = renderer;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#22303c';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.setTransform(
    camera.zoom, 0, 0, camera.zoom,
    CANVAS_WIDTH / 2 - camera.x * camera.zoom,
    CANVAS_HEIGHT / 2 - camera.y * camera.zoom,
  );
  ctx.drawImage(renderer.worldCanvas, 0, 0);
  drawSkidsAndDust(ctx, renderer);
  for (const car of game.cars) drawCar(ctx, car);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  if (game.phase === 'title') {
    drawTitleScreen(ctx);
    return;
  }
  drawHud(ctx, game);
  if (game.phase === 'countdown') drawCountdown(ctx, game);
  if (game.phase === 'racing') {
    const s = game.race.states.get(game.player);
    if (s.lap === 3 && !s.finished) drawBanner(ctx, 'FINAL LAP', 'One more lap — hold it together');
  }
  if (game.phase === 'finished') {
    drawBanner(ctx, 'FINISH', game.results[0].car.isPlayer ? 'You win the Sunset Coast GP!' : `${game.results[0].car.name} takes the win`);
    drawResultsScreen(ctx, game);
  }
}
