export const TERRAIN_MODES = ['pangea', 'continents', 'continentsAndIslands'] as const;
export type TerrainMode = (typeof TERRAIN_MODES)[number];

export function isTerrainMode(value: unknown): value is TerrainMode {
	return TERRAIN_MODES.some((mode) => mode === value);
}
