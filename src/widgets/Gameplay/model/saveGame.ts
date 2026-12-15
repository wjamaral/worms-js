import { isBotTurn } from '../../../entities/Bot/model/controller';
import { FREE_FOR_ALL_COLORS } from '../../../entities/Match/model/colors';
import { MAX_PARTY_PLAYERS, teamLimit, validateMode } from '../../../entities/Match/model/match';
import { TerrainModel } from '../../../entities/Terrain/model/terrain';
import { isTerrainMode, type TerrainMode } from '../../../entities/Terrain/model/terrainMode';
import type { GameWorld } from '../../../entities/World/model/world';
import type { Game } from './simulation';

export type GameMode = 'pvp' | 'bot' | 'lobby';
export type SavedGame = {
	version: 1;
	savedAt: number;
	mode: Exclude<GameMode, 'lobby'>;
	world: Omit<GameWorld, 'terrain'>;
	terrain: Uint8Array;
	terrainMode?: TerrainMode;
	game: Game;
};
export function createSnapshot(game: Game, world: GameWorld, mode: GameMode): SavedGame {
	if (mode === 'lobby' || game.match.config.mode.type === 'online')
		throw new Error('Lobby matches cannot be saved');
	const { terrain, ...settings } = world;
	return {
		version: 1,
		savedAt: Date.now(),
		mode,
		world: { ...settings },
		terrain: terrain.exportCells(),
		...(terrain.mode !== 'pangea' ? { terrainMode: terrain.mode } : {}),
		game: structuredClone(game),
	};
}
export function restoreSnapshot(snapshot: SavedGame): {
	game: Game;
	world: GameWorld;
	mode: SavedGame['mode'];
} {
	if (snapshot?.version !== 1 || !['pvp', 'bot'].includes(snapshot.mode))
		throw new Error('Unsupported save');
	const { width, height, seed, wind, waterLevel } = snapshot.world;
	if (
		![width, height, seed, wind, waterLevel].every(Number.isFinite) ||
		width < 1 ||
		height < 1 ||
		width * height > 64_000_000 ||
		!Number.isInteger(width) ||
		!Number.isInteger(height)
	)
		throw new Error('Invalid saved world');
	if (
		!(snapshot.terrain instanceof Uint8Array) ||
		snapshot.terrain.length !== width * height ||
		(snapshot.terrainMode !== undefined && !isTerrainMode(snapshot.terrainMode))
	)
		throw new Error('Invalid saved terrain');
	const game: Game & { fuseNotice?: { fuse: number; until: number } | null } = structuredClone(
		snapshot.game
	);
	if (
		!game?.match ||
		!Array.isArray(game.worms) ||
		game.worms.length < 2 ||
		!(game.healthFeedback instanceof Map) ||
		!Array.isArray(game.projectiles) ||
		!game.explosions ||
		!Number.isFinite(game.time)
	)
		throw new Error('Invalid saved match');
	if (game.weaponNotice === undefined)
		game.weaponNotice = game.fuseNotice ? { weapon: 'grenade', ...game.fuseNotice } : null;
	delete game.fuseNotice;
	for (const team of ['RED', 'BLUE'] as const)
		if (
			!Number.isInteger(game.match.config[team]) ||
			game.match.config[team] < 1 ||
			game.match.config[team] > teamLimit(game.match.config.party)
		)
			throw new Error('Invalid saved roster');
	const { rotationPlayers, party, RED, BLUE } = game.match.config;
	if (
		rotationPlayers !== undefined &&
		(party !== 'teams' ||
			!Number.isInteger(rotationPlayers) ||
			rotationPlayers < 2 ||
			rotationPlayers > MAX_PARTY_PLAYERS ||
			RED !== BLUE ||
			RED + BLUE !== game.worms.length)
	)
		throw new Error('Invalid saved teams');
	// Older v1 bot saves had only the outer mode. Preserve compatibility with explicit teams.
	game.match.config.mode = validateMode(
		game.match.config.mode ??
			(snapshot.mode === 'bot'
				? { type: 'bot', humanTeam: 'RED', botTeam: 'BLUE' }
				: { type: 'hotseat' })
	);
	if (game.match.config.mode.type === 'online') throw new Error('Online saves unsupported');
	if ((snapshot.mode === 'bot') !== (game.match.config.mode.type === 'bot'))
		throw new Error('Conflicting saved mode');
	// Legacy saves had a shared selection. Only the current team's choice is recoverable.
	if (game.match.config.party) game.playerWeapons ??= {};
	if (game.match.config.party === 'freeForAll') {
		for (const worm of game.worms) {
			worm.color ??= FREE_FOR_ALL_COLORS[game.match.turnOrder.indexOf(worm.id)];
		}
	}
	if (!game.teamWeapons) {
		game.teamWeapons = { RED: 'bazooka', BLUE: 'bazooka' };
		const owner = game.worms.find(
			(w) => w.id === game.match.turnOrder[game.match.turnCursor]
		)?.team;
		if (owner) game.teamWeapons[owner] = game.weapon.selectedWeapon;
	}
	if (isBotTurn(game) && game.match.turnState === 'CONTROL') {
		game.pendingCommands = [];
		game.weapon.isCharging = false;
		game.weapon.charge = 0;
		game.weapon.shooterId = null;
		game.inputNeedsNeutral = true;
	}
	const terrain = new TerrainModel(width, height, seed, snapshot.terrainMode);
	terrain.restoreCells(snapshot.terrain);
	game.paused = false;
	return { game, world: { ...snapshot.world, terrain }, mode: snapshot.mode };
}
function openDatabase(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open('worms-js', 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore('saves');
		};
		request.onsuccess = () => {
			resolve(request.result);
		};
		request.onerror = () => {
			reject(request.error);
		};
		request.onblocked = () => {
			reject(new Error('Storage blocked'));
		};
	});
}
function accessSlot(operation: 'read'): Promise<SavedGame | undefined>;
function accessSlot(operation: 'exists'): Promise<boolean>;
function accessSlot(operation: 'write' | 'delete', snapshot?: SavedGame): Promise<undefined>;
async function accessSlot(
	operation: 'read' | 'write' | 'exists' | 'delete',
	snapshot?: SavedGame
): Promise<SavedGame | boolean | undefined> {
	const db = await openDatabase();
	try {
		return await new Promise((resolve, reject) => {
			const tx = db.transaction(
				'saves',
				['read', 'exists'].includes(operation) ? 'readonly' : 'readwrite'
			);
			const store = tx.objectStore('saves');
			const request =
				operation === 'read'
					? store.get('current')
					: operation === 'exists'
						? store.count('current')
						: operation === 'delete'
							? store.delete('current')
							: store.put(snapshot, 'current');
			tx.oncomplete = () => {
				resolve(
					operation === 'read'
						? request.result
						: operation === 'exists'
							? request.result > 0
							: undefined
				);
			};
			tx.onerror = () => {
				reject(tx.error);
			};
			tx.onabort = () => {
				reject(tx.error ?? new Error('Storage transaction aborted'));
			};
		});
	} finally {
		db.close();
	}
}
export async function saveGame(game: Game, world: GameWorld, mode: GameMode) {
	await accessSlot('write', createSnapshot(game, world, mode));
}
export function loadGame() {
	return accessSlot('read');
}
export function hasSavedGame() {
	return accessSlot('exists');
}
export function deleteSavedGame() {
	return accessSlot('delete');
}
