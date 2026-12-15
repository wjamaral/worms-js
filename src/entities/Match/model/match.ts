import type { TeamCounts } from '../../Worm/model/spawn';
import type { Team, Worm } from '../../Worm/model/worm';
import { DEFAULT_MATCH_CLOCK, type MatchClock } from './clock';

export type MatchMode =
	| { type: 'hotseat' }
	| { type: 'online' }
	| { type: 'bot'; humanTeam: Team; botTeam: Team };
export type PartyFormat = 'teams' | 'freeForAll';
/** Logical map width, independent of the number of people sharing each team. */
export function matchWorldWidth(worms: number) {
	return 1792 + Math.max(0, worms - 4) * 256;
}
export const MAX_PARTY_PLAYERS = 16;
export const MAX_WORMS_PER_PLAYER = 4;
export const MAX_WORMS_PER_TEAM = 8;
export function validWormCount(value: unknown, format?: PartyFormat): value is number {
	return (
		typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= 1 &&
		value <= (format === 'freeForAll' ? MAX_WORMS_PER_PLAYER : MAX_WORMS_PER_TEAM)
	);
}
export function teamLimit(format?: PartyFormat) {
	if (format === 'freeForAll') return (MAX_PARTY_PLAYERS * MAX_WORMS_PER_PLAYER) / 2;
	return format ? MAX_PARTY_PLAYERS / 2 : 3;
}
export function partyCounts(players: number, wormsPerTeam?: number): TeamCounts {
	if (wormsPerTeam !== undefined && !validWormCount(wormsPerTeam))
		throw new RangeError('Invalid worms per team');
	if (!Number.isInteger(players) || players < 2 || players > MAX_PARTY_PLAYERS)
		throw new RangeError(`A party must have 2–${MAX_PARTY_PLAYERS} players`);
	return {
		RED: wormsPerTeam ?? Math.ceil(players / 2),
		BLUE: wormsPerTeam ?? Math.floor(players / 2),
	};
}
// In free-for-all each player has a private roster. RED and BLUE only interleave spawn slots.
export function partyConfig(format: PartyFormat, players: number, size?: number): MatchConfig {
	const counts = partyCounts(players, format === 'teams' ? size : undefined);
	if (format === 'teams')
		return { ...counts, party: format, rotationPlayers: size ? players : undefined };
	if (size !== undefined && !validWormCount(size, format))
		throw new RangeError('Invalid worms per player');
	const total = players * (size ?? 1);
	return {
		party: format,
		RED: Math.ceil(total / 2),
		BLUE: Math.floor(total / 2),
		...(total > players ? { ffaPlayers: players } : {}),
	};
}
export type MatchConfig = TeamCounts & {
	ffaPlayers?: number;
	party?: PartyFormat;
	rotationPlayers?: number;
	clock?: MatchClock;
	playerNames?: string[];
	teamNames?: Partial<Record<Team, string>>;
	mode?: MatchMode;
};
export function validateMode(mode: MatchMode): MatchMode {
	if (mode.type === 'hotseat' || mode.type === 'online') return { type: mode.type };
	if (
		mode.type !== 'bot' ||
		!['RED', 'BLUE'].includes(mode.humanTeam) ||
		!['RED', 'BLUE'].includes(mode.botTeam) ||
		mode.humanTeam === mode.botTeam
	)
		throw new RangeError('Invalid bot teams');
	return { ...mode };
}
export type TurnState = 'TURN_START' | 'CONTROL' | 'FIRING' | 'SETTLING' | 'TURN_END' | 'MATCH_END';
export type MatchResult = Team | 'DRAW' | `${Team}-${number}` | null;
export const MATCH = {
	turnSeconds: DEFAULT_MATCH_CLOCK.turnSeconds,
	gameSeconds: DEFAULT_MATCH_CLOCK.matchSeconds,
	introSeconds: 3,
	retreatSeconds: 3,
	stabilitySeconds: 0.35,
	velocityEpsilon: 0.01,
	observationSeconds: 2.5,
} as const;
export function turnOrder(worms: Worm[]) {
	const ordinal = (worm: Worm) => Number(worm.id.slice(worm.id.lastIndexOf('-') + 1));
	const teams = (['RED', 'BLUE'] as const).map((team) =>
		worms.filter((w) => w.team === team).sort((a, b) => ordinal(a) - ordinal(b))
	);
	return Array.from({ length: Math.max(...teams.map((t) => t.length)) }, (_, i) =>
		teams.flatMap((team) => (team[i] ? [team[i].id] : []))
	).flat();
}
export function createMatch(worms: Worm[], config: MatchConfig = { RED: 3, BLUE: 3 }) {
	for (const team of ['RED', 'BLUE'] as const)
		if (
			!Number.isInteger(config[team]) ||
			config[team] < 1 ||
			config[team] > teamLimit(config.party)
		)
			throw new RangeError('Invalid team size for this match format');
	const order = turnOrder(worms);
	return {
		config: {
			...(config.ffaPlayers ? { ffaPlayers: config.ffaPlayers } : {}),
			...(config.party ? { party: config.party } : {}),
			...(config.party === 'teams' && config.rotationPlayers
				? { rotationPlayers: config.rotationPlayers, playerNames: config.playerNames }
				: {}),
			...(config.clock ? { clock: { ...config.clock } } : {}),
			mode: validateMode(config.mode ?? { type: 'hotseat' }),
			RED: config.RED,
			BLUE: config.BLUE,
			teamNames: {
				RED: config.teamNames?.RED?.trim() || 'RED',
				BLUE: config.teamNames?.BLUE?.trim() || 'BLUE',
			},
		},
		initialRoster: {
			RED: worms.filter((w) => w.team === 'RED').map((w) => w.id),
			BLUE: worms.filter((w) => w.team === 'BLUE').map((w) => w.id),
		},
		turnOrder: order,
		...(config.ffaPlayers ? { playerCursors: Array<number>(config.ffaPlayers).fill(-1) } : {}),
		turnCursor: 0,
		/** Last used roster slot per team; casualties never grant consecutive team turns. */
		teamTurnCursor: {
			RED: order[0]?.startsWith('RED') ? 0 : -1,
			BLUE: order[0]?.startsWith('BLUE') ? 0 : -1,
		},
		turnIndex: 0,
		activeWormId: (order[0] ?? null) as string | null,
		turnState: 'TURN_START' as TurnState,
		retreatTicks: null as number | null,
		turnTimeRemaining: config.clock?.turnSeconds ?? MATCH.turnSeconds,
		matchTimeRemaining: config.clock?.matchSeconds ?? MATCH.gameSeconds,
		phaseTime: 0,
		settleStableTime: 0,
		result: null as MatchResult,
		endedAt: null as number | null,
	};
}
export type MatchState = ReturnType<typeof createMatch>;
/** Each team cycles through its players independently of casualties and worm order. */
export function turnPlayerIndex(match: MatchState) {
	const { config, turnIndex } = match;
	if (config.ffaPlayers)
		return match.turnOrder.indexOf(match.activeWormId ?? '') % config.ffaPlayers;
	if (!config.rotationPlayers) return match.turnOrder.indexOf(match.activeWormId ?? '');
	const side = turnIndex % 2;
	const players = Math.floor((config.rotationPlayers + 1 - side) / 2);
	return side + 2 * (Math.floor(turnIndex / 2) % players);
}
export function canControl(match: MatchState) {
	return match.turnState === 'CONTROL' && match.activeWormId !== null;
}
export function livingTeamWorms(worms: Worm[], team: Team) {
	return worms.filter((w) => w.team === team && w.alive);
}
export function teamCurrentHp(worms: Worm[], team: Team) {
	return worms.filter((w) => w.team === team && w.alive).reduce((hp, w) => hp + w.hp, 0);
}
export function teamMaxHp(match: MatchState, team: Team) {
	return match.initialRoster[team].length * 100;
}
function standings(worms: Worm[]) {
	const scores = new Map<number | string, { id: string; hp: number }>();
	for (const worm of worms) {
		if (!worm.alive) continue;
		const owner = worm.playerIndex ?? worm.id;
		const score = scores.get(owner) ?? { id: worm.id, hp: 0 };
		score.hp += worm.hp;
		scores.set(owner, score);
	}
	return [...scores.values()];
}
export function matchResult(worms: Worm[], party?: PartyFormat): MatchResult {
	if (party === 'freeForAll') {
		const alive = standings(worms);
		return alive.length > 1 ? null : ((alive[0]?.id as MatchResult) ?? 'DRAW');
	}
	const red = livingTeamWorms(worms, 'RED').length,
		blue = livingTeamWorms(worms, 'BLUE').length;
	return red && blue ? null : red ? 'RED' : blue ? 'BLUE' : 'DRAW';
}
export function timeoutResult(worms: Worm[], party?: PartyFormat): Exclude<MatchResult, null> {
	if (party === 'freeForAll') {
		const living = standings(worms).sort((a, b) => b.hp - a.hp);
		return living[0] && living[0].hp !== living[1]?.hp
			? (living[0].id as Exclude<MatchResult, null>)
			: 'DRAW';
	}
	const red = teamCurrentHp(worms, 'RED'),
		blue = teamCurrentHp(worms, 'BLUE');
	return red === blue ? 'DRAW' : red > blue ? 'RED' : 'BLUE';
}
export function nextLivingCursor(match: MatchState, worms: Worm[], start = match.turnCursor + 1) {
	const players = match.config.ffaPlayers;
	if (players && match.playerCursors) {
		const living = new Set(worms.filter((w) => w.alive).map((w) => w.id));
		const slots = match.turnOrder.length / players;
		for (let offset = 0; offset < players; offset++) {
			const player = (start + offset) % players;
			const last: number = match.playerCursors[player];
			for (let step = 1; step <= slots; step++) {
				const index = player + ((last + step) % slots) * players;
				if (living.has(match.turnOrder[index])) return index;
			}
		}
		return null;
	}
	if (match.config.party === 'freeForAll') {
		for (let offset = 0; offset < match.turnOrder.length; offset++) {
			const index = (start + offset) % match.turnOrder.length;
			if (worms.some((worm) => worm.id === match.turnOrder[index] && worm.alive)) return index;
		}
		return null;
	}
	const currentTeam = worms.find((w) => w.id === match.turnOrder[match.turnCursor])?.team;
	const nextTeam = currentTeam === 'RED' ? 'BLUE' : 'RED';
	// Older saves lack a team ledger. Recover the preceding slot from their original order.
	let previous = match.teamTurnCursor?.[nextTeam];
	if (previous === undefined) {
		previous = -1;
		for (let offset = 1; offset <= match.turnOrder.length; offset++) {
			const index = (match.turnCursor - offset + match.turnOrder.length) % match.turnOrder.length;
			if (worms.some((w) => w.id === match.turnOrder[index] && w.team === nextTeam)) {
				previous = index;
				break;
			}
		}
	}
	for (let offset = 1; offset <= match.turnOrder.length; offset++) {
		const index = (previous + offset) % match.turnOrder.length;
		if (worms.some((w) => w.id === match.turnOrder[index] && w.alive && w.team === nextTeam))
			return index;
	}
	let fallback: number | null = null;
	for (let offset = 0; offset < match.turnOrder.length; offset++) {
		const index = (start + offset) % match.turnOrder.length;
		const worm = worms.find((w) => w.id === match.turnOrder[index] && w.alive);
		if (!worm) continue;
		if (worm.team !== currentTeam) return index;
		fallback ??= index;
	}
	return fallback;
}
