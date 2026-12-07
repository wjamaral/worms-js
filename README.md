# Worms.js

Worms.js is a small, non-commercial browser game inspired by Worms Armageddon. The aim is to recreate a simplified version of the classic Worms feel in the browser: tiny teams, careful shots and a destructible island.
This is an unofficial fan project, made with respect for Team17 and the original creators. It is not affiliated with or endorsed by Team17.

Original project from https://github.com/Ragna13377/worms-js

## Play

[Play Worms.js in your browser](https://wjamaral.github.io/worms-js/)

## Release notes

### v0.3.0

- Pick from three terrain modes. Pangea has higher ground and narrower ocean margins. Continents adds large landmasses rising from the sea or suspended in the air. Continents & Islands adds smaller landmasses that can overlap the continents at different heights.
- Enter a seed when creating a match to reproduce the same terrain and starting positions with the same map size and roster.
- Worms from either team can start on either side of the map, with safe spacing and clearance above water.
- Flooding starts after 30% of the match. The water rises from 25% to 55% of the map height by the time the clock runs out, drowning worms it reaches.
- Set the match and turn lengths against the bot. The new-game screen keeps the Classic format visible in bot mode and uses consistent typography for settings.

### v0.2.0

- Play with up to 16 players online or 10 on the same device, in two different new modes: 2 teams or Free for all.
- Set your own match and turn lengths.
- New weapon: Sheep. Release it, then blow it up when you’re ready.
- Mobile support: Play on your phone with touch controls and pinch-to-zoom.
- General Hud improvements


## Planned Features
- More weapons
- Bot difficult selection
- Sounds


## Features

- Destructible terrain.
- Bazooka, Grenade and Sheep, with wind, explosions, knockback and fall damage.
- Worms-style movement, aiming, charging and grenade fuse controls.
- 1v1, 2v2 and 3v3 teams.
- Local hot-seat and a Medium bot.
- Online private rooms through an invite link, with reconnect recovery and a live ping indicator.
- Local save/load for offline modes.
- Animated worms and a classic-inspired presentation.

## Tech

TypeScript, React, Next.js, Three.js, React Three Fiber, Drei, WebGL and GLSL, with Cloudflare Workers, Durable Objects and WebSockets for online play. Gameplay uses a custom deterministic fixed-step simulation; online matches synchronize validated input instead of streaming the entire world every frame.

## Implementation notes

- Destructible raster terrain is rendered through dynamic Three.js textures.
- Worms and projectiles run in a deterministic simulation.
- Online gameplay prefers direct WebRTC; Cloudflare handles lobby, signaling, recovery, fallback and state hash checkpoints.
- Clients replay the committed input history to recover after reconnects or synchronization errors.



## Project commands

Run these commands from the repository root after installing dependencies with `npm ci`.

| Task | Command |
| --- | --- |
| Start the local game at `http://localhost:3000` | `npm run dev` |
| Run the test suite | `npm test` |
| Generate Markdown release notes from the latest reachable `v*` tag to `HEAD` | `npm run --silent release:notes` |
| Generate notes for an explicit range | `npm run --silent release:notes -- v0.2.0 HEAD` |
| Commit staged changes, with the usual Git hooks | `npm run git:commit -- "Describe the change"` |
| Merge a committed local branch into local `main` | `npm run git:merge-main -- codex/my-branch` |
| Push the current branch to the `fork` remote | `npm run git:push` |
| Build and publish the game to the `gh-pages` branch on `origin` | `npm run deploy` |
| Publish the multiplayer worker to Cloudflare | `npm --prefix realtime run deploy` |

Release notes are a draft based on commit subjects and are printed to the terminal. You can paste the reviewed notes into this README. Stage the intended files with `git add` before committing. The merge requires a clean working tree and leaves you on `main`. If Git reports conflicts, resolve them and complete the merge, or run `git merge --abort`. To push to a different remote, pass its name, for example `npm run git:push -- origin`.

GitHub Pages publication runs the static build automatically and requires write access to the destination. The Cloudflare command requires `npm --prefix realtime ci` and Wrangler authentication.
