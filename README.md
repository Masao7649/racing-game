# Sunset Coast Grand Prix

An original top-down 2D arcade racer. Four open-wheelers, three laps, one
coastal circuit: a long start straight past the grandstand, a hairpin, S-curves,
a sweeping carousel and a tight chicane, with the ocean and a sandy beach along
the west edge. Plain Canvas 2D and WebAudio, no libraries, no network requests —
open `game/index.html` from any static server and play.

## How to play

- **Enter / click** — start the race (or race again from the results screen)
- **Arrows / WASD** — drive and steer
- **Space** — brake
- **R** — restart the race
- **M** — mute the engine and skid sounds

The race starts with a 3-2-1 countdown under the start lights. You start last
on the grid; beat MIA, LEO and NOVA over 3 laps. Laps only count after you pass
the checkpoints at 25%, 50% and 75% of the lap and cross the checkered line —
reversing across it wins you nothing. Grass and sand slow you down, the cyan
chevron pads on the south straight boost you, and hard steering at speed makes
the rear slide and leaves skid marks. The HUD shows lap, position, time, best
lap, speed and a live minimap.

## Files

- `game/index.html` — page + canvas
- `game/src/main.js` — boot, input, game loop, world stepper
- `game/src/track.js` — spline circuit, road tests, checkpoints, boost pads, world painting
- `game/src/car.js` — car physics, drawing, drift and dust
- `game/src/ai.js` — AI drivers (centreline + lane, corner speeds, rubber-banding)
- `game/src/race.js` — laps, timing, positions, results
- `game/src/render.js` — camera, HUD, minimap, particles, screens
- `game/src/audio.js` — synthesised WebAudio engine hum and skid noise
- `game/src/shots.js` — deterministic `?shot=start|play|finish` scenes for screenshots
- `main.ts` — entry program: copies `game/` + `screenshots/` to the output dir and writes `dossier.json`
- `serve.ts` — tiny static server for local play (`node serve.ts`, then http://localhost:8080)
- `shots.json` — the three screenshot scenes and their query strings

## Screenshots

Taken with headless Chrome from the `?shot=` scenes (`seed=1`): the grid under
the start lights, mid-race action, and the results screen after the player
finishes. The first by name is the cover.
