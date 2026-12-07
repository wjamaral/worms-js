/** Start is a fraction of match time. Levels are fractions of map height from the bottom. */
export const FLOOD = {
	startAfter: 0.3,
	initialHeight: 0.25,
	finalHeight: 0.55,
} as const;

export function floodWaterLevel(height: number, elapsedFraction = 0) {
	const progress = Math.min(
		1,
		Math.max(0, (elapsedFraction - FLOOD.startAfter) / (1 - FLOOD.startAfter))
	);
	return (
		height * (FLOOD.initialHeight + (FLOOD.finalHeight - FLOOD.initialHeight) * progress - 0.5)
	);
}
