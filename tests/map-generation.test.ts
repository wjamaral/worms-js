import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { prepareMatch } from '../realtime/src/match';
import { parseTerrainSeed } from '../src/entities/Terrain/model/seed';
import { TerrainModel } from '../src/entities/Terrain/model/terrain';
import { WORLD_WIDTH_FACTOR } from '../src/entities/World/model/world';
import { WORM } from '../src/entities/Worm/model/config';
import { supportAt } from '../src/entities/Worm/model/support';
import { createOnlineGame } from '../src/shared/realtime/onlineMatch';
import { createMatchWorld } from '../src/widgets/Gameplay/model/matchWorld';
import { createSnapshot, restoreSnapshot } from '../src/widgets/Gameplay/model/saveGame';
import { createGame } from '../src/widgets/Gameplay/model/simulation';

const digest = (cells: Uint8Array) => createHash('sha256').update(cells).digest('hex');

it('generates broad sea and airborne continents with overlapping columns deterministically', () => {
	const { config } = prepareMatch(3, undefined, undefined, 42, 'continents');
	const { world } = createOnlineGame(config);
	const { terrain, waterLevel } = world;
	const waterRow = Math.floor(waterLevel - terrain.bottom);
	let layeredColumns = 0;
	let seaColumns = 0;
	for (let col = 0; col < terrain.width; col++) {
		if (!terrain.cellAt(col, waterRow)) continue;
		seaColumns++;
		let row = waterRow + 1;
		while (row < terrain.height && terrain.cellAt(col, row)) row++;
		while (row < terrain.height && !terrain.cellAt(col, row)) row++;
		if (row < terrain.height) layeredColumns++;
	}
	expect(layeredColumns).toBeGreaterThan(terrain.width * 0.1);
	expect(seaColumns).toBeGreaterThan(terrain.width * 0.3);
	const hash = digest(terrain.exportCells());
	expect(digest(createOnlineGame(config).world.terrain.exportCells())).toBe(hash);
	expect(digest(createOnlineGame({ ...config, seed: 7 }).world.terrain.exportCells())).not.toBe(
		hash
	);
	const pangea = new TerrainModel(terrain.width, terrain.height, terrain.seed);
	expect(digest(pangea.exportCells())).not.toBe(hash);
	const explicitPangea = new TerrainModel(terrain.width, terrain.height, terrain.seed, 'pangea');
	expect(digest(explicitPangea.exportCells())).toBe(digest(pangea.exportCells()));
});

it('adds traversable islands without removing any of the continents', () => {
	const { config } = prepareMatch(3, undefined, undefined, 42, 'continentsAndIslands');
	const { world, game } = createOnlineGame(config);
	const { terrain } = world;
	const { width, height, seed } = terrain;
	const continents = new TerrainModel(width, height, seed, 'continents').exportCells();
	const fullMap = terrain.exportCells();
	const additions = fullMap.map((cell, index) => cell - continents[index]);
	expect(additions.includes(255)).toBe(false);
	expect(game.worms).toHaveLength(6);
	let islands = 0;
	let overlaps = false;
	for (let index = 0; index < additions.length; index++) {
		if (!additions[index]) continue;
		additions[index] = 0;
		const cells = [index];
		let supportsWorm = false;
		for (let cursor = 0; cursor < cells.length; cursor++) {
			const cell = cells[cursor];
			const column = cell % width;
			const row = Math.floor(cell / width);
			for (const neighbor of [cell - 1, cell + 1, cell - width, cell + width]) {
				if (!additions[neighbor]) continue;
				additions[neighbor] = 0;
				cells.push(neighbor);
			}
			if (terrain.cellAt(column, row + 1)) continue;
			const x = terrain.left + column + 0.5;
			const y = terrain.bottom + row + 1 + WORM.radius + WORM.skin;
			if (!supportsWorm && !terrain.collideCircle(x, y, WORM.radius)) {
				const support = supportAt(terrain, x, y, WORM.radius);
				supportsWorm = !!support && Math.abs(support.slope) < Math.PI / 7;
			}
			for (let below = row - 1; !overlaps && below >= 0; below--)
				overlaps = continents[below * width + column] === 1;
		}
		expect(supportsWorm).toBe(true);
		islands++;
	}
	expect(islands).toBe(3);
	expect(overlaps).toBe(true);
	expect(digest(createOnlineGame(config).world.terrain.exportCells())).toBe(digest(fullMap));
});

it.each(['continents', 'continentsAndIslands'] as const)(
	'restores a damaged %s map from a local save',
	(mode) => {
		const counts = { RED: 3, BLUE: 3 };
		const world = createMatchWorld(576, 480, 7, counts, mode);
		const game = createGame(world, counts);
		const { terrain } = world;
		const original = digest(terrain.exportCells());
		const { x, y } = game.worms[0].position;
		terrain.destroyCircle(x, y - 15, 20);
		const damaged = digest(terrain.exportCells());
		expect(damaged).not.toBe(original);
		const restored = restoreSnapshot(createSnapshot(game, world, 'pvp')).world.terrain;
		expect(restored.mode).toBe(mode);
		expect(digest(restored.exportCells())).toBe(damaged);
		expect(restored.initialSurface).toEqual(terrain.initialSurface);
	}
);

it('honors explicit online seeds, including zero, and rejects values outside the seed range', () => {
	for (const seed of [0, 42, 0xffffffff]) {
		expect(parseTerrainSeed(String(seed))).toBe(seed);
		const { config } = prepareMatch(1, undefined, undefined, seed);
		expect(config.seed).toBe(seed);
		const { world } = createOnlineGame(config);
		const local = createMatchWorld(1280 / WORLD_WIDTH_FACTOR, 720, seed, { RED: 1, BLUE: 1 });
		expect(digest(world.terrain.exportCells())).toBe(digest(local.terrain.exportCells()));
	}
	for (const invalid of ['', '-1', '1.5', '1e2', '4294967296'])
		expect(parseTerrainSeed(invalid)).toBeNull();
});

it('different online rooms receive fresh seeds and distinct terrain while peers share one map', () => {
	const rooms = Array.from({ length: 8 }, () => prepareMatch(1).config);
	expect(new Set(rooms.map((r) => r.seed)).size).toBe(8);
	const terrain = (seed: number) => {
		const world = createMatchWorld(1280, 720, seed, { RED: 1, BLUE: 1 });
		return createHash('sha256').update(world.terrain.exportCells()).digest('hex');
	};
	const hashes = rooms.map((r) => terrain(r.seed));
	expect(new Set(hashes).size).toBe(8);
	expect(terrain(rooms[0].seed)).toBe(hashes[0]);
});

it('local match generation varies terrain by seed for either roster', () => {
	for (const count of [1, 3]) {
		const worlds = [13377, 42, 71, 98123].map((seed) =>
			createMatchWorld(1280, 720, seed, { RED: count, BLUE: count })
		);
		const hashes = worlds.map((w) =>
			createHash('sha256').update(w.terrain.exportCells()).digest('hex')
		);
		expect(new Set(hashes).size).toBe(4);
	}
});
