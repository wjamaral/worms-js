import { expect, it } from 'vitest';
import { prepareMatch } from '../realtime/src/match';
import { TERRAIN_MODES } from '../src/entities/Terrain/model/terrainMode';
import { createOnlineGame } from '../src/shared/realtime/onlineMatch';
import { SEATS } from '../src/shared/realtime/protocol';

it.each([4, 8, 16])('spreads %i worms across all terrain styles', (total) => {
	const gaps: number[] = [];
	for (const terrain of TERRAIN_MODES) {
		for (const seed of [0, 7, 42, 13377]) {
			const { config } = prepareMatch(
				3,
				{
					format: 'teams',
					seats: SEATS.slice(0, 4),
					wormsPerTeam: total / 2,
				},
				undefined,
				seed,
				terrain
			);
			const { game, world } = createOnlineGame(config);
			expect(world.width).toBe(config.worldWidth);
			expect(game.worms).toHaveLength(total);
			const xs = game.worms.map((w) => w.position.x).sort((a, b) => a - b);
			for (let i = 1; i < xs.length; i++) gaps.push(xs[i] - xs[i - 1]);
		}
	}
	expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeGreaterThan(200);
	expect(Math.min(...gaps)).toBeGreaterThanOrEqual(128);
});
