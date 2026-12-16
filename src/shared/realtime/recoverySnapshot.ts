import type { GameWorld } from '../../entities/World/model/world';
import type { HealthFeedback } from '../../entities/Worm/model/healthFeedback';
import type { Game } from '../../widgets/Gameplay/model/simulation';
import { InputTimeline } from './inputTimeline';
import { type ServerMessage, validCommit } from './protocol';

type Snapshot = {
	game: Omit<Game, 'healthFeedback' | 'explosions'> & {
		healthFeedback: Array<[string, HealthFeedback]>;
		explosions: Omit<Game['explosions'], 'deathEmitted'> & { deathEmitted: string[] };
	};
	world: Omit<GameWorld, 'terrain'>;
	terrain: string;
	timeline: ReturnType<InputTimeline['snapshot']>;
};

// Inflate into the exact map size, even if a malformed stream expands further.
async function terrainCells(encoded: string, size: number) {
	const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
	const reader = new Blob([bytes])
		.stream()
		.pipeThrough(new DecompressionStream('gzip'))
		.getReader();
	const cells = new Uint8Array(size);
	let offset = 0;
	try {
		while (true) {
			const chunk = await reader.read();
			if (chunk.done) break;
			cells.set(chunk.value, offset);
			offset += chunk.value.length;
		}
	} finally {
		await reader.cancel();
	}
	if (offset !== size) throw new Error('INVALID_TERRAIN');
	return cells;
}

export async function restoreServerState(
	simulation: { game: Game; world: GameWorld },
	recovery: Extract<ServerMessage, { type: 'RECOVERY_BEGIN' }>
) {
	if (!recovery.snapshot) throw new Error('MISSING_SNAPSHOT');
	const state: Snapshot = JSON.parse(recovery.snapshot);
	const { game, world, timeline } = state;
	if (
		world.width !== simulation.world.width ||
		world.height !== simulation.world.height ||
		world.seed !== simulation.world.seed ||
		!Number.isFinite(world.wind) ||
		!Number.isFinite(world.waterLevel) ||
		game.match.config.mode.type !== 'online' ||
		game.worms.length !== simulation.game.worms.length ||
		!timeline.events.every(
			(e) =>
				validCommit(e) && e.matchId === recovery.matchId && e.effectiveTick === recovery.targetTick
		)
	)
		throw new Error('INVALID_SNAPSHOT');
	// JSON encodes the inactive jump timer (-Infinity) as null.
	for (const worm of game.worms) worm.highJumpStartedAt ??= -Infinity;
	simulation.game = {
		...game,
		healthFeedback: new Map(game.healthFeedback),
		explosions: { ...game.explosions, deathEmitted: new Set(game.explosions.deathEmitted) },
	};
	simulation.world.wind = world.wind;
	simulation.world.waterLevel = world.waterLevel;
	simulation.world.terrain.restoreCells(
		await terrainCells(state.terrain, world.width * world.height)
	);
	return InputTimeline.restore(recovery.targetTick, recovery.serverSequence, timeline);
}
