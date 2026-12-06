export type MatchClock = { matchSeconds: number; turnSeconds: number };

export const DEFAULT_MATCH_CLOCK: MatchClock = { matchSeconds: 600, turnSeconds: 45 };
export const MATCH_CLOCK_LIMITS = {
	matchMinutes: { min: 1, max: 20 },
	turnSeconds: { min: 10, max: 120 },
} as const;

export function isMatchClock(value: unknown): value is MatchClock {
	if (!value || typeof value !== 'object') return false;
	const { matchSeconds, turnSeconds } = value as Partial<MatchClock>;
	const minutes = Number(matchSeconds) / 60;
	return (
		typeof matchSeconds === 'number' &&
		Number.isInteger(minutes) &&
		minutes >= MATCH_CLOCK_LIMITS.matchMinutes.min &&
		minutes <= MATCH_CLOCK_LIMITS.matchMinutes.max &&
		typeof turnSeconds === 'number' &&
		Number.isInteger(turnSeconds) &&
		turnSeconds >= MATCH_CLOCK_LIMITS.turnSeconds.min &&
		turnSeconds <= MATCH_CLOCK_LIMITS.turnSeconds.max
	);
}
