import { expect, it } from 'vitest';
import { floodWaterLevel } from '../src/entities/World/model/flood';
import { createWorld } from '../src/entities/World/model/world';
import { WORM } from '../src/entities/Worm/model/config';
import { createSnapshot, restoreSnapshot } from '../src/widgets/Gameplay/model/saveGame';
import { advanceGame, createGame } from '../src/widgets/Gameplay/model/simulation';

const idle = { moveDirection: 0 as const, commands: [] };
const dt = WORM.fixedStep;

it('holds the initial level through 30% and rises linearly to the cap', () => {
	const aboveBottom = (fraction: number) => floodWaterLevel(720, fraction) + 360;
	expect(aboveBottom(0)).toBeCloseTo(180);
	expect(aboveBottom(0.3)).toBeCloseTo(180);
	expect(aboveBottom(0.65)).toBeCloseTo(288);
	expect(aboveBottom(1)).toBeCloseTo(396);
	expect(aboveBottom(1.2)).toBeCloseTo(396);
});

it('drowns a stationary worm when the rising surface reaches it and resumes from saves', () => {
	const world = createWorld(800, 600, 7);
	const clock = { matchSeconds: 60, turnSeconds: 20 };
	const game = createGame(world, { RED: 1, BLUE: 1, clock });
	const cells = new Uint8Array(world.width * world.height);
	for (let row = 0; row < 420; row++)
		cells.fill(1, row * world.width + (row < 180 ? 0 : world.width / 2), (row + 1) * world.width);
	world.terrain.restoreCells(cells);
	for (const [index, worm] of game.worms.entries()) {
		worm.position = { x: index === 0 ? -200 : 200, y: (index === 0 ? -120 : 120) + WORM.radius };
		worm.grounded = true;
	}
	game.match.matchTimeRemaining = 42 + dt;
	advanceGame(game, world, idle, dt);
	expect(world.waterLevel).toBeCloseTo(-150);
	const victim = game.worms[0];
	expect(victim.alive).toBe(true);

	game.match.matchTimeRemaining = 35.5;
	game.paused = true;
	advanceGame(game, world, idle, dt);
	expect(world.waterLevel).toBeCloseTo(-150);
	game.paused = false;
	advanceGame(game, world, idle, dt);
	expect(world.waterLevel).toBeGreaterThan(-150);
	expect(victim.alive).toBe(true);

	const restored = restoreSnapshot(createSnapshot(game, world, 'pvp'));
	expect(restored.world.waterLevel).toBe(world.waterLevel);
	for (let tick = 0; tick < 60; tick++) advanceGame(game, world, idle, dt);
	for (let frame = 0; frame < 20; frame++) advanceGame(restored.game, restored.world, idle, dt * 3);
	expect(world.waterLevel).toBe(restored.world.waterLevel);
	expect(victim.alive).toBe(false);
	expect(victim.animationState).toBe('drown');
	expect(game.worms[1].alive).toBe(true);
});
