export function parseTerrainSeed(value: string): number | null {
	const seed = Number(value);
	return /^\d+$/.test(value) && Number.isInteger(seed) && seed <= 0xffffffff ? seed : null;
}
