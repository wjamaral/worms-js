# Worms.js

Worms.js is a small, non-commercial browser game inspired by Worms Armageddon. The aim is to recreate a simplified version of the classic Worms feel in the browser: tiny teams, careful shots and a destructible island.

This is an unofficial fan project, made with respect for Team17 and the original creators. It is not affiliated with or endorsed by Team17.

## Play

[Play Worms.js in your browser](https://ragna13377.github.io/worms-js/)

## Release notes

### Unreleased

#### Multiplayer and match settings

- Added local hot-seat and private online matches for 2–10 players, with one worm per player. Choose two automatically balanced teams or free-for-all.
- Free-for-all players can enter their own names and each get a distinct color. Eliminated players are skipped in the turn order.
- Local matches and online rooms can set the match length from 1 to 20 minutes and the turn length from 10 to 120 seconds. The defaults are 10 minutes and 45 seconds. Online guests see the settings before the match starts.

#### Weapons and combat

- Added the Sheep to the weapon menu on **F5**. Press **Space** to release it and press **Space** again to detonate it early. The sheep hops at varying heights, turns around at walls and sinks without exploding. Its movement is synchronized in online matches.
- The **1–5** keys set the sheep's fuse independently of the grenade's fuse. The sheep's countdown starts one second after release and defaults to five seconds. Touch players can use the **Fuse** menu.
- Added sprite animations for the running sheep and for a worm holding it on flat ground and slopes. The [weapon menu reference](docs/references/weapon-menu.png) records the shortcut layout for future additions.
- Weapon selection appears at the top of the screen. The bazooka shows its name, and the grenade and sheep also show their fuse settings.
- Explosion visuals, damage radius and crater size scale with a weapon's maximum damage. Bazooka and Grenade deal up to 50 HP each. Sheep deals up to 75 HP. Damage falls off with distance.

#### Controls and interface

- Added smartphone buttons for movement, aim, jumping, firing, weapon selection, fuse settings and pause. Hold **Fire** to charge a bazooka or grenade shot, then release to fire. The Sheep has separate release and detonate actions.
- Drag the map with one finger to pan and pinch with two fingers to zoom. With a mouse, drag with the left button to pan and scroll to zoom around the pointer.
- Moved the wind indicator away from the right-side touch controls and enlarged both time-setting fields for readability.
- English is now the default language. Existing language preferences are preserved.
- The existing cursor icon stays visible during gameplay and in menus. The footer links to [this fork](https://github.com/wjamaral/worms-js) and the [original repository](https://github.com/Ragna13377/worms-js).

## Features

- Destructible terrain.
- Bazooka and Grenade, with wind, explosions, knockback and fall damage.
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
