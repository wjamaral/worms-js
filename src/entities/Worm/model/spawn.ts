import { MAX_PARTY_PLAYERS, matchWorldWidth, type PartyFormat } from '../../Match/model/match';
import { seededRandom } from '../../Terrain/model/terrain';
import type { GameWorld } from '../../World/model/world';
import { SPAWN, WORM } from './config';
import { wormNames } from './names';
import { restingY, supportAt } from './support';
import { createWorm, type Team, type Worm } from './worm';

export type TeamCounts = Record<Team, number>;

export function spawnWorms(
	world: GameWorld,
	counts: TeamCounts = { RED: 3, BLUE: 3 },
	party?: PartyFormat
) {
	for (const count of Object.values(counts))
		if (!Number.isInteger(count) || count < 1 || count > (party ? MAX_PARTY_PLAYERS / 2 : 3))
			throw new RangeError('Invalid team size for this match format');
	const worms: Worm[] = [];
	let bestLayout: Worm[] = [];
	const total = counts.RED + counts.BLUE;
	const names = wormNames(world.seed);
	const random = seededRandom(world.seed ^ 0x5702);
	const margin = SPAWN.edgeMargin + WORM.radius;
	const span = Math.max(0, world.width - margin * 2);
	// Leave room for water and slopes. Keep compact legacy worlds playable.
	const compact = world.width < matchWorldWidth(total);
	const distance = compact
		? SPAWN.teammateDistance
		: Math.max(
				SPAWN.minRosterDistance,
				Math.min(SPAWN.maxRosterDistance, Math.floor(world.width / (2.25 * total)))
			);
	const opponentDistance =
		party === 'freeForAll' || (party && compact)
			? distance
			: Math.max(distance, SPAWN.opponentDistance);
	const trySpawn = (team: Team, x: number) => {
		if (
			!span ||
			worms.some(
				(worm) => Math.abs(worm.position.x - x) < (worm.team === team ? distance : opponentDistance)
			)
		)
			return;
		const height = world.terrain.heightAt(x);
		if (height === null || height <= world.waterLevel + SPAWN.waterMargin) return;
		const y = restingY(world.terrain, x, height + WORM.radius + 4, height, WORM.radius);
		if (y === null || y - WORM.radius <= world.waterLevel + SPAWN.waterMargin) return;
		const support = supportAt(world.terrain, x, y, WORM.radius);
		if (!support || Math.abs(support.slope) > SPAWN.maxSlope) return;
		for (const offset of [-WORM.radius, 0, WORM.radius]) {
			const side = world.terrain.heightAt(x + offset);
			if (side === null || Math.abs(side - height) > WORM.radius * 0.8) return;
		}
		const number = worms.filter((worm) => worm.team === team).length + 1;
		const worm = createWorm(`${team}-${number}`, team, x, y);
		worm.name = names[worms.length];
		worms.push(worm);
	};
	// Early placements can leave too little room for the rest of the roster.
	for (let layout = 0; layout < SPAWN.layoutAttempts; layout++) {
		worms.length = 0;
		for (const team of ['RED', 'BLUE'] as const) {
			const teamCount = () => worms.filter((worm) => worm.team === team).length;
			for (
				let attempt = 0;
				attempt < SPAWN.attemptsPerTeam && teamCount() < counts[team];
				attempt++
			)
				trySpawn(team, world.terrain.left + margin + random() * span);
			for (let index = 0; index < SPAWN.fallbackCandidates && teamCount() < counts[team]; index++)
				trySpawn(
					team,
					world.terrain.left + margin + ((index + 0.5) / SPAWN.fallbackCandidates) * span
				);
		}
		if (worms.length === total) return { worms, missing: 0 };
		if (worms.length > bestLayout.length) bestLayout = worms.slice();
	}
	return { worms: bestLayout, missing: total - bestLayout.length };
}
