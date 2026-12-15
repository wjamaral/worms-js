import { expect, it } from 'vitest';
import { prepareMatch } from '../realtime/src/match';
import { partyCounts, turnPlayerIndex } from '../src/entities/Match/model/match';
import { LobbyClient, parseServerMessage } from '../src/shared/realtime/client';
import { createOnlineGame, OnlineMatch } from '../src/shared/realtime/onlineMatch';
import { SEATS } from '../src/shared/realtime/protocol';
import { createSnapshot, restoreSnapshot } from '../src/widgets/Gameplay/model/saveGame';
import { advanceMatchClock } from '../src/widgets/Gameplay/model/turns';

it('rotates four players through eight worms per team and skips only the eliminated worm', () => {
	const seats = SEATS.slice(0, 4);
	const { config } = prepareMatch(3, { format: 'teams', seats, wormsPerTeam: 8 }, undefined, 7);
	const session = new OnlineMatch(new LobbyClient(), config, 'HOST');
	const { game } = session.simulation;
	expect(game.match.config).toMatchObject({ RED: 8, BLUE: 8 });
	const casualty = game.worms.find((worm) => worm.id === 'RED-2');
	if (!casualty) throw new Error('Missing second red worm');
	casualty.alive = false;
	for (let turn = 0; turn < 32; turn++) {
		game.match.turnState = 'CONTROL';
		expect(session.owner).toBe(seats[turn % 4]);
		const round = Math.floor(turn / 2);
		const red = [1, 3, 4, 5, 6, 7, 8][round % 7];
		expect(game.match.activeWormId).toBe(turn % 2 ? `BLUE-${(round % 8) + 1}` : `RED-${red}`);
		game.match.turnState = 'TURN_END';
		advanceMatchClock(game, 1 / 60);
	}
	session.dispose();
});

it('cycles each team independently after casualties, including seats with gaps', () => {
	const seats = ['HOST', 'GUEST', 'PLAYER4', 'PLAYER6', 'PLAYER7'] as const;
	const { config } = prepareMatch(
		3,
		{ format: 'teams', seats: [...seats], wormsPerTeam: 2 },
		undefined,
		7
	);
	const session = new OnlineMatch(new LobbyClient(), config, 'PLAYER4');
	const { game } = session.simulation;
	expect(game.worms).toHaveLength(4);
	for (const worm of game.worms) if (worm.team === 'RED' && worm.id !== 'RED-1') worm.alive = false;
	for (const owner of ['HOST', 'GUEST', 'PLAYER4', 'PLAYER6', 'PLAYER7', 'GUEST', 'HOST']) {
		game.match.turnState = 'CONTROL';
		expect(session.owner).toBe(owner);
		if (owner === 'HOST' || owner === 'PLAYER4' || owner === 'PLAYER7')
			expect(game.match.activeWormId).toBe('RED-1');
		game.match.turnState = 'TURN_END';
		advanceMatchClock(game, 1 / 60);
	}
	session.dispose();
});

it.each(['pangea', 'continents', 'continentsAndIslands'] as const)(
	'spawns the full two teams of eight roster on %s',
	(terrain) => {
		const { config } = prepareMatch(
			3,
			{ format: 'teams', seats: SEATS.slice(0, 4), wormsPerTeam: 8 },
			undefined,
			7,
			terrain
		);
		const message = { type: 'MATCH_PREPARE', config };
		expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
		const { game } = createOnlineGame(config);
		expect(game.worms).toHaveLength(16);
		expect(new Set(game.worms.map((w) => w.name)).size).toBe(16);
	}
);

it('restores the local rotation and enlarged roster', () => {
	const { config } = prepareMatch(
		3,
		{ format: 'teams', seats: SEATS.slice(0, 4), wormsPerTeam: 8 },
		undefined,
		7
	);
	const { game, world } = createOnlineGame(config);
	game.match.config.mode = { type: 'hotseat' };
	game.match.turnIndex = 6;
	const saved = restoreSnapshot(createSnapshot(game, world, 'pvp'));
	expect(saved.game.worms).toHaveLength(16);
	expect(turnPlayerIndex(saved.game.match)).toBe(2);
});

it.each([0, 1.5, 9])('rejects invalid counts of %s', (wormsPerTeam) => {
	expect(() => partyCounts(4, wormsPerTeam)).toThrow();
	const { config } = prepareMatch(3, { format: 'teams', seats: SEATS.slice(0, 2) }, undefined, 7);
	expect(
		parseServerMessage(
			JSON.stringify({
				type: 'MATCH_PREPARE',
				config: { ...config, party: { ...config.party, wormsPerTeam } },
			})
		)
	).toBeNull();
});
