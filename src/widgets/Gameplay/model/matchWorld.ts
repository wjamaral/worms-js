import { type MatchConfig, matchWorldWidth } from '../../../entities/Match/model/match';
import type { TerrainMode } from '../../../entities/Terrain/model/terrainMode';
import { createWorld, WORLD_WIDTH_FACTOR } from '../../../entities/World/model/world';
import { spawnWorms } from '../../../entities/Worm/model/spawn';

/** Reject random maps without enough safe, separated spawn sites for both teams. */
export function createMatchWorld(
	width: number,
	height: number,
	seed: number,
	counts: MatchConfig,
	mode?: TerrainMode
) {
	// Online dimensions come from the coordinator, including for replays.
	if (counts.mode?.type !== 'online')
		width = Math.max(width, matchWorldWidth(counts.RED + counts.BLUE) / WORLD_WIDTH_FACTOR);
	for (let attempt = 0; attempt < 32; attempt++) {
		const world = createWorld(width, height, (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, mode);
		if (!spawnWorms(world, { RED: counts.RED, BLUE: counts.BLUE }, counts.party).missing)
			return world;
	}
	throw new RangeError('Could not generate a map with a complete team roster');
}
