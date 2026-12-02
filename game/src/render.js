// render.js — camera, HUD, minimap and particles.
//
// The world is painted once (track.js paintWorld) onto a static canvas; each
// frame blits the visible slice of it, then skid marks, cars and particles,
// then the HUD. The HUD is drawn on the same canvas so screenshots capture the
// whole game exactly as the player sees it.

import { SAMPLES, SAMPLE_COUNT, WORLD, ROAD_HALF, TOTAL_LAPS, CHECKPOINTS, TRACK_LENGTH } from './track.js';
import { kmh, drawCar } from './car.js';
import { formatTime, positionOf } from './race.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

// --- particles --------------------------------------------------------------

/** Skid marks (persistent, fading) and dust puffs (short-lived). */
export function makeParticles() {
  return {
    skids: [], // { x, y, angle, life }
    dust: [], // { x, y, r, life }
    pushSkid(x, y, angle) {
      this.skids.push({ x, y, angle, life: 1 });
      if (this.skids.length > 420) this.skids.splice(0, this.skids.length - 420);
    },
    pushDust(x, y) {
      if (this.dust.length > 90) return;
      this.dust.push({ x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 20, r: 6 + Math.random() * 10, life: 1 });
    },
    step(dt) {
      for (const s of this.skids) s.life -= dt * 0.12;
      this.skids = this.skids.filter((s) => s.life > 0);
      for (const d of this.dust) {
        d.life -= dt * 1.8;
        d.r += dt * 26;
      }
      this.dust = this.dust.filter((d) => d.life > 0);
    },
  };
}

// --- camera -----------------------------------------------------------------

/** Smooth follow camera: position lerps to the player, clamped to the world. */
export function makeCamera() {
  return { x: 700, y: 1950, zoom: 1 };
}

export function stepCamera(cam, target, dt) {
  const k = 1 - Math.exp(-dt * 5);
  cam.x += (target.x - cam.x) * k;
  cam.y += (target.y - cam.y) * k;
  cam.x = Math.max(VIEW_W / 2 - 40, Math.min(WORLD.width - VIEW_W / 2 + 40, cam.x));
  cam.y = Math.max(VIEW_H / 2 - 40, Math.min(WORLD.height - VIEW_H / 2 + 40, cam.y));
}

// --- frame ------------------------------------------------------------------

/**
 * Draw one frame. `race` holds the cars and state; `worldCanvas` is the static
 * paint; `cam` the camera; `flash` is 1 on the frame the lights go out.
 */
export function drawFrame(g, race, worldCanvas, cam, particles, time) {
  g.clearRect(0, 0, VIEW_W, VIEW_H);
  g.save();
  const scale = cam.zoom;
  g.translate(VIEW_W / 2, VIEW_H / 2);
  g.scale(scale, scale);
  g.translate(-cam.x, -cam.y);

  // Static world.
  g.drawImage(worldCanvas, 0, 0);

  // Skid marks.
  for (const s of particles.skids) {
    g.save();
    g.translate(s.x, s.y);
    g.rotate(s.angle);
    g.fillStyle = `rgba(20,20,20,${0.5 * s.life})`;
    g.fillRect(-14, -3, 28, 6);
    g.restore();
  }

  // Cars, furthest first is unnecessary top-down; draw AI then the player.
  const cars = [...race.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of cars) drawCar(g, car);

  // Dust puffs.
  for (const d of particles.dust) {
    g.fillStyle = `rgba(214,196,150,${0.5 * d.life})`;
    g.beginPath();
    g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  drawHud(g, race, time);
}

// --- HUD --------------------------------------------------------------------

function panel(g, x, y, w, h) {
  g.fillStyle = 'rgba(10,14,20,0.72)';
  g.beginPath();
  g.roundRect(x, y, w, h, 10);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.lineWidth = 1.5;
  g.stroke();
}

function drawHud(g, race, time) {
  const player = race.cars[0];
  const pos = positionOf(player, race.cars);
  const lap = Math.min(player.lap + 1, TOTAL_LAPS);

  // Top-left: lap, position, times.
  panel(g, 16, 14, 250, 118);
  g.fillStyle = '#ffd23e';
  g.font = 'bold 30px sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillText(`LAP ${lap}/${TOTAL_LAPS}`, 30, 50);
  g.fillStyle = '#fff';
  g.font = 'bold 22px sans-serif';
  g.fillText(`POS ${pos}/${race.cars.length}`, 30, 80);
  g.fillStyle = '#cfe3ff';
  g.font = '20px sans-serif';
  g.fillText(`TIME ${formatTime(race.raceTime)}`, 30, 108);
  g.fillText(`BEST ${formatTime(player.bestLap)}`, 30, 128);

  // Top-right: speed, big digits + bar.
  const speed = kmh(player);
  panel(g, VIEW_W - 226, 14, 210, 96);
  g.fillStyle = '#fff';
  g.font = 'bold 52px sans-serif';
  g.textAlign = 'right';
  g.fillText(String(speed), VIEW_W - 66, 68);
  g.font = 'bold 18px sans-serif';
  g.fillStyle = '#ffd23e';
  g.fillText('km/h', VIEW_W - 30, 68);
  const frac = Math.min(1, speed / 210);
  g.fillStyle = 'rgba(255,255,255,0.2)';
  g.fillRect(VIEW_W - 210, 84, 178, 10);
  g.fillStyle = frac > 0.85 ? '#ff5a5a' : '#37d67a';
  g.fillRect(VIEW_W - 210, 84, 178 * frac, 10);

  // Bottom-right: minimap.
  drawMinimap(g, race);

  // Bottom-left: controls hint.
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.font = '15px sans-serif';
  g.textAlign = 'left';
  g.fillText('Arrows / WASD drive  •  SPACE brake  •  R restart  •  M mute', 18, VIEW_H - 16);

  // Countdown lights.
  if (race.state === 'countdown') {
    const lit = Math.ceil(race.countdown); // 3, 2, 1
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let i = 0; i < 3; i += 1) {
      g.beginPath();
      g.arc(VIEW_W / 2 - 70 + i * 70, VIEW_H / 2 - 40, 26, 0, Math.PI * 2);
      g.fillStyle = i < lit ? '#ff2e2e' : '#3a0d0d';
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = 3;
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.font = 'bold 44px sans-serif';
    g.textAlign = 'center';
    g.fillText(lit > 0 ? String(lit) : 'GO!', VIEW_W / 2, VIEW_H / 2 + 60);
  }

  // Banner (FINAL LAP / FINISH) — not over the results screen.
  if (race.message && time < race.messageUntil && race.state !== 'finished') {
    g.fillStyle = '#ffd23e';
    g.font = 'bold 54px sans-serif';
    g.textAlign = 'center';
    g.fillText(race.message, VIEW_W / 2, 150);
  }

  // Title screen.
  if (race.state === 'title') {
    g.fillStyle = 'rgba(8,12,18,0.62)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.fillStyle = '#ffd23e';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.fillText('SUNSET COAST', VIEW_W / 2, 210);
    g.fillStyle = '#fff';
    g.fillText('GRAND PRIX', VIEW_W / 2, 280);
    g.font = '22px sans-serif';
    g.fillStyle = '#cfe3ff';
    g.fillText('3 laps  •  4 cars  •  coast circuit — stay on the asphalt, mind the hairpin', VIEW_W / 2, 330);
    g.fillStyle = '#fff';
    g.font = 'bold 28px sans-serif';
    g.fillText('Press ENTER or click to race', VIEW_W / 2, 420);
    g.font = '18px sans-serif';
    g.fillStyle = '#9fb4cc';
    g.fillText('You are the yellow #7 car. Boost pads glow cyan on the main straight.', VIEW_W / 2, 460);
  }

  // Results screen.
  if (race.state === 'finished' && race.results) {
    g.fillStyle = 'rgba(8,12,18,0.72)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.fillStyle = '#ffd23e';
    g.font = 'bold 48px sans-serif';
    g.textAlign = 'center';
    g.fillText('RACE COMPLETE', VIEW_W / 2, 130);
    const rows = race.results;
    rows.forEach((car, i) => {
      const y = 200 + i * 52;
      g.fillStyle = car.isPlayer ? '#ffd23e' : '#fff';
      g.font = 'bold 26px sans-serif';
      g.textAlign = 'left';
      g.fillText(`${i + 1}.  ${car.name}`, VIEW_W / 2 - 220, y);
      g.textAlign = 'right';
      g.fillText(car.finished ? formatTime(car.finishTime) : 'DNF', VIEW_W / 2 + 220, y);
    });
    g.fillStyle = '#cfe3ff';
    g.font = '22px sans-serif';
    g.textAlign = 'center';
    const p = race.results.find((c) => c.isPlayer);
    g.fillText(`Your best lap ${formatTime(p.bestLap)}  •  Press R to race again`, VIEW_W / 2, 200 + rows.length * 52 + 30);
  }
}

function drawMinimap(g, race) {
  const mw = 230;
  const mh = 150;
  const x0 = VIEW_W - mw - 16;
  const y0 = VIEW_H - mh - 16;
  panel(g, x0, y0, mw, mh);
  const sx = (mw - 24) / WORLD.width;
  const sy = (mh - 24) / WORLD.height;
  const s = Math.min(sx, sy);
  const ox = x0 + 12 + (mw - 24 - WORLD.width * s) / 2;
  const oy = y0 + 12 + (mh - 24 - WORLD.height * s) / 2;
  g.strokeStyle = '#8b93a3';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i <= SAMPLE_COUNT; i += 1) {
    const p = SAMPLES[i % SAMPLE_COUNT];
    const px = ox + p.x * s;
    const py = oy + p.y * s;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.stroke();
  // Finish marker.
  const f = SAMPLES[0];
  g.fillStyle = '#fff';
  g.fillRect(ox + f.x * s - 4, oy + f.y * s - 4, 8, 8);
  // Car dots.
  for (const car of race.cars) {
    g.fillStyle = car.color;
    g.beginPath();
    g.arc(ox + car.x * s, oy + car.y * s, car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#000';
    g.lineWidth = 1;
    g.stroke();
  }
}
