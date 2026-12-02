# Sunset Coast Grand Prix

An original top-down 2D arcade racing game, built for the Make.Fun
best-racing-game bounty. No libraries, no network requests: plain Canvas 2D
and WebAudio, all in `game/`.

## Play

Serve `game/` and open it in a desktop browser:

```
node serve.ts   # http://localhost:8080
```

Arrow keys or WASD to drive, Space to brake, R to restart, M to mute.
Three laps around the coastal circuit against three AI cars (Mia, Leo, Nova),
with a hairpin, S-curves, a carousel, a chicane, boost pads on the main
straight, off-track slowdown, drift and dust, collisions, lap times and a
best lap.

## Screenshots

`?shot=start|play|finish&seed=1` renders deterministic scenes (grid with the
start lights, mid-race action, the finish/results screen) for screenshots.

## Files

- `game/index.html` — page + canvas + HUD.
- `game/src/main.js` — boot, input, game loop, world stepper.
- `game/src/track.js` — circuit spline, road rendering, off-track test, checkpoints.
- `game/src/car.js` — car physics, open-wheeler drawing, drift and dust.
- `game/src/ai.js` — AI drivers following the centreline.
- `game/src/race.js` — laps, timing, positions, results.
- `game/src/render.js` — camera, HUD, minimap, particles.
- `game/src/audio.js` — synthesised engine hum and skid (WebAudio, no files).
- `game/src/shots.js` — deterministic screenshot scenes.
- `main.ts` — entrypoint: copies `game/` + `screenshots/` and writes `dossier.json`.
- `vendor/makefun-game.ts` — the make.fun dossier library, unchanged from the kit.

## License

MIT — see `LICENSE`.
