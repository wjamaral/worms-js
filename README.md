# Worms.js

Worms.js is a small, non-commercial browser game inspired by Worms Armageddon. The aim is to recreate a simplified version of the classic Worms feel in the browser: tiny teams, careful shots and a destructible island.
This is an unofficial fan project, made with respect for Team17 and the original creators. It is not affiliated with or endorsed by Team17.

Original project from https://github.com/Ragna13377/worms-js

## Play

[Play Worms.js in your browser](https://wjamaral.github.io/worms-js/)

## Release notes

### v0.6.2

- Fixed a bug that left worms unable to jump, select a weapon or fire after landing between terrain and another worm.

### v0.6.1

- Render rooms now restore the current game and terrain after a disconnect or a long pause in a background tab.
- The game detects silent connections and retries automatically. Other players can keep playing during recovery.

### v0.6.0

- New online rooms use Render Free by default. Choose Cloudflare from the same screen when creating a room.
- Invites automatically connect everyone to the chosen server. Older invites still use Cloudflare.
- On Render, the match continues while a disconnected player reconnects and catches up.

### v0.5.0

- Choose one to four worms per player in local and online Free-for-all matches.
- Players take turns with their surviving worms. When time runs out, the highest combined health wins.

### v0.4.0

- New weapons: Fire Punch and Baseball Bat.
- Retreat movement.
- Enable Team Rotation to share a team of one to eight worms with other players.
- Map size and starting distances now scale with the number of worms.
- Updated the Sheep icon.

### v0.3.0

- Three terrain modes: Pangea, Continents, and Continents & Islands.
- Use a map seed to reproduce terrain and starting positions.
- Flooding mechanics.
- Improved new-game screen layout and settings consistency.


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
- Bazooka, Grenade, Sheep, Fire Punch and Baseball Bat, with wind, explosions, knockback and fall damage.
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

### Publishing a release

1. Merge the gameplay changes into main and run the tests. Review the draft from `npm run --silent release:notes` and rewrite it for players.
2. Run `npm run release:prepare -- X.Y.Z "First change" "Second change"` with the next version and one argument per bullet. This updates the menu version in package.json, both lockfile entries and the top release in this README.
3. Review the diff, commit those three files, then run `git tag -a vX.Y.Z -m "Worms.js vX.Y.Z"` and `npm run release:check`. Push main and the tag together with `git push --atomic fork main vX.Y.Z`.
4. Deploy the multiplayer worker if its code or shared protocol changed. Run `npm run deploy` to publish the game. The predeploy check requires a clean checkout, matching versions, release notes and a tag on the current commit.
5. Verify the public menu version and its release notes link. Use the same notes for the GitHub release.

Stage the intended files with `git add` before committing. The merge requires a clean working tree and leaves you on `main`. If Git reports conflicts, resolve them and complete the merge, or run `git merge --abort`. To push to a different remote, pass its name, for example `npm run git:push -- origin`.

GitHub Pages publication runs the static build automatically and requires write access to the destination. The Cloudflare command requires `npm --prefix realtime ci` and Wrangler authentication.
