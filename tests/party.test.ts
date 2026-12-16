import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { claimGuest, type Lobby, roomState, seatForToken } from '../realtime/src/lobby';
import { beginRecovery, coordinate, prepareMatch } from '../realtime/src/match';
import {
	matchResult,
	nextLivingCursor,
	type PartyFormat,
	partyCounts,
	timeoutResult,
	turnPlayerIndex,
} from '../src/entities/Match/model/match';
import { LobbyClient, parseServerMessage } from '../src/shared/realtime/client';
import { createOnlineGame, OnlineMatch } from '../src/shared/realtime/onlineMatch';
import type { ServerMessage } from '../src/shared/realtime/protocol';
import { parseClientMessage, SEATS } from '../src/shared/realtime/protocol';
import { createMatchWorld } from '../src/widgets/Gameplay/model/matchWorld';
import { createSnapshot, restoreSnapshot } from '../src/widgets/Gameplay/model/saveGame';
import { createGame } from '../src/widgets/Gameplay/model/simulation';

it.each([4, 8])('keeps %i players near real time at 165 ms round-trip latency', (count) => {
	const seats = SEATS.slice(0, count);
	const server = prepareMatch(
		3,
		{ format: 'freeForAll', seats },
		{ matchSeconds: 60, turnSeconds: 10 },
		7
	);
	let now = 0;
	const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
	const queue: { at: number; deliver: () => void }[] = [];
	const transmit = (deliver: () => void) => queue.push({ at: now + 82.5, deliver });
	const receivers: ((message: ServerMessage) => void)[] = [];
	const players = seats.map((seat) => {
		const client = new LobbyClient();
		client.onMessage = (receive) => {
			receivers.push(receive);
			return () => {};
		};
		client.send = (message) => {
			transmit(() => {
				for (const response of coordinate(server, seat, message))
					transmit(() => {
						for (const receive of receivers) receive(response);
					});
			});
		};
		return new OnlineMatch(client, server.config, seat);
	});
	try {
		for (const player of players) player.ready();
		for (let frame = 1; frame <= (count === 8 ? 1000 : 310); frame++) {
			const end = (frame * 1000) / 60;
			while (queue.length && queue[0].at <= end) {
				now = queue[0].at;
				queue.shift()?.deliver();
			}
			now = end;
			for (const [index, player] of players.entries()) {
				if (index === 7 && frame > 240 && frame <= 360) continue;
				if (count === 8 && index === 0 && (frame === 260 || frame === 280))
					player.propose({ moveDirection: frame === 260 ? 1 : 0, commands: [] });
				player.advance(1 / 60);
			}
			if (count === 8 && frame === 360) {
				expect(players[0].diagnostics().tick).toBeGreaterThan(330);
				expect(server.history).toHaveLength(2);
			}
		}
		const ticks = players.map((player) => player.diagnostics().tick);
		expect(new Set(ticks).size).toBe(1);
		expect(ticks[0]).toBeGreaterThanOrEqual(count === 8 ? 940 : 295);
		if (count === 8) expect(server.owner).toBe('GUEST');
	} finally {
		clock.mockRestore();
		for (const player of players) player.dispose();
	}
});

it.each<PartyFormat>(['teams', 'freeForAll'])(
	'spawns one distinct character per local player in %s',
	(party) => {
		const config = { ...partyCounts(10), party };
		const world = createMatchWorld(1280 / 2.25, 720, 7, config);
		const game = createGame(world, config);
		expect(game.missing).toBe(0);
		expect(new Set(game.match.turnOrder).size).toBe(10);
		const first = game.worms.find((worm) => worm.id === game.match.turnOrder[0]);
		assert(first);
		for (const worm of game.worms) {
			if (worm.id !== first.id && worm.team === first.team) worm.alive = false;
		}
		expect(matchResult(game.worms, party)).toBeNull();
		for (const worm of game.worms) worm.alive = worm.team === first.team;
		expect(matchResult(game.worms, party)).toBe(party === 'teams' ? first.team : null);
		for (const worm of game.worms) worm.alive = worm.id === first.id;
		expect(matchResult(game.worms, party)).toBe(party === 'teams' ? first.team : first.id);
		expect(timeoutResult(game.worms, party)).toBe(party === 'teams' ? first.team : first.id);
	}
);

it('saves and restores named players and distinct colors in a local party', () => {
	const config = {
		...partyCounts(10),
		party: 'freeForAll' as const,
		playerNames: ['  Lívia  ', '雷', ''],
		clock: { matchSeconds: 720, turnSeconds: 60 },
	};
	const world = createMatchWorld(576, 720, 7, config);
	const game = createGame(world, config);
	const restored = restoreSnapshot(createSnapshot(game, world, 'pvp'));
	expect(restored.game.match.config.party).toBe('freeForAll');
	expect(restored.game.match.config.clock).toEqual(config.clock);
	expect(restored.game.match.matchTimeRemaining).toBe(720);
	expect(restored.game.match.turnTimeRemaining).toBe(60);
	expect(restored.game.match.turnOrder).toEqual(game.match.turnOrder);
	const roster = restored.game.match.turnOrder.map((id) =>
		restored.game.worms.find((worm) => worm.id === id)
	);
	expect(roster).toHaveLength(10);
	expect(roster[0]?.name).toBe('Lívia');
	expect(roster[1]?.name).toBe('雷');
	expect(roster[2]?.name).toBeTruthy();
	expect(new Set(roster.map((worm) => worm?.color)).size).toBe(10);
	expect(roster.every((worm) => worm?.color)).toBe(true);
});

it('skips eliminated players and draws a free-for-all when top health is tied', () => {
	const config = { ...partyCounts(4), party: 'freeForAll' as const };
	const game = createGame(createMatchWorld(576, 720, 5, config), config);
	const eliminated = game.worms.find((worm) => worm.id === game.match.turnOrder[1]);
	assert(eliminated);
	eliminated.alive = false;
	expect(nextLivingCursor(game.match, game.worms)).toBe(2);
	expect(timeoutResult(game.worms, config.party)).toBe('DRAW');
});

it.each<PartyFormat>(['teams', 'freeForAll'])(
	'reserves 16 seats and rejects player 17 in %s',
	(party) => {
		let lobby: Lobby = {
			roomId: 'ABC234',
			hostToken: 'host',
			expiresAt: 100,
			party,
			names: Object.fromEntries(SEATS.map((seat) => [seat, '界'.repeat(20)])),
		};
		for (const seat of SEATS.slice(1)) {
			const reserved = claimGuest(lobby, seat);
			assert(reserved);
			lobby = reserved;
			expect(seatForToken(lobby, seat)).toBe(seat);
		}
		expect(claimGuest(lobby, 'overflow')).toBeNull();
		const state = roomState(lobby, [...SEATS]);
		expect(state).toMatchObject({
			ready: true,
			full: true,
			party: { connected: 16 },
		});
		expect(state.players?.map((player) => player.seat)).toEqual(SEATS);
		expect(roomState(lobby, ['HOST']).players).toEqual([{ seat: 'HOST', name: '界'.repeat(20) }]);
		const snapshot = { type: 'ROOM_STATE', state };
		expect(parseServerMessage(JSON.stringify(snapshot))).toEqual(snapshot);
	}
);

it.each<PartyFormat>(['teams', 'freeForAll'])('starts a named 16-player match in %s', (format) => {
	const names = SEATS.map((_, index) => `${index + 1}`.padEnd(20, '界'));
	const config = { ...prepareMatch(3, { format, seats: [...SEATS], names }).config, seed: 7 };
	const message = { type: 'MATCH_PREPARE', config };
	expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
	const { game } = createOnlineGame(config);
	expect(game.missing).toBe(0);
	const roster = game.match.turnOrder.map((id) => game.worms.find((worm) => worm.id === id));
	expect(roster.map((worm) => worm?.name)).toEqual(names);
	if (format === 'freeForAll') expect(new Set(roster.map((worm) => worm?.color)).size).toBe(16);
});

it('waits for all players, authenticates the current owner, and restores all participants', () => {
	expect(parseClientMessage(JSON.stringify({ type: 'SET_PLAYER_NAME', name: 'Rita' }))).toEqual({
		type: 'SET_PLAYER_NAME',
		name: 'Rita',
	});
	expect(
		parseClientMessage(JSON.stringify({ type: 'SET_PLAYER_NAME', name: 'x'.repeat(21) }))
	).toBeNull();
	expect(
		parseClientMessage(JSON.stringify({ type: 'SET_PLAYER_NAME', name: 'Rita', seat: 'HOST' }))
	).toBeNull();
	const seats = [...SEATS];
	const match = prepareMatch(3, { format: 'freeForAll', seats });
	const matchId = match.config.matchId;
	const prepare = { type: 'MATCH_READY' as const, matchId, direct: true };
	const initial = {
		type: 'CHECKPOINT' as const,
		matchId,
		checkpointId: 'initial',
		logicalTick: 0,
		turnIndex: 0,
		hash: '12345678',
		owner: 'HOST' as const,
	};
	expect(parseClientMessage(JSON.stringify(initial))).toEqual(initial);
	for (const seat of seats.slice(0, -1)) {
		expect(coordinate(match, seat, initial)).toEqual([]);
		expect(coordinate(match, seat, prepare)).toEqual([]);
	}
	expect(coordinate(match, 'PLAYER16', initial)[0].type).toBe('CHECKPOINT_OK');
	expect(coordinate(match, 'PLAYER16', prepare)).toEqual([{ type: 'MATCH_GO', matchId }]);
	const input = {
		type: 'INPUT_PROPOSE' as const,
		matchId,
		clientSequence: 1,
		clientTick: 0,
		turnIndex: 0,
		change: { commands: [] },
	};
	expect(() => coordinate(match, 'PLAYER16', input)).toThrow('INPUT_FORBIDDEN');
	expect(coordinate(match, 'HOST', input)[0]).toMatchObject({ type: 'INPUT_COMMIT', seat: 'HOST' });
	const turn = { ...initial, checkpointId: 'turn-1', turnIndex: 1, owner: 'PLAYER16' as const };
	for (const seat of seats) coordinate(match, seat, turn);
	expect(coordinate(match, 'PLAYER16', { ...input, turnIndex: 1 })[0]).toMatchObject({
		type: 'INPUT_COMMIT',
		seat: 'PLAYER16',
	});
	beginRecovery(match);
	const restored = {
		type: 'RECOVERY_READY' as const,
		matchId,
		recoveryId: match.recoveryId,
		targetTick: match.targetTick,
		hash: '12345678',
		turnIndex: 1,
		ended: false,
		owner: 'PLAYER16' as const,
	};
	for (const seat of seats.slice(0, -1)) expect(coordinate(match, seat, restored)).toEqual([]);
	expect(coordinate(match, 'PLAYER16', restored)[0].type).toBe('RECOVERY_GO');
	expect(match.owner).toBe('PLAYER16');
});

it('maps the invited seats onto separate deterministic characters even when a seat was vacated', () => {
	const config = {
		...prepareMatch(3, { format: 'teams', seats: ['HOST', 'PLAYER3', 'PLAYER10'] }).config,
		seed: 7,
	};
	const { game } = createOnlineGame(config);
	assert(config.party);
	const clients = config.party.seats.map(
		(seat) => new OnlineMatch(new LobbyClient(), config, seat)
	);
	expect(new Set(clients.map((client) => client.playerName)).size).toBe(3);
	for (const client of clients) {
		client.simulation.game.match.activeWormId = game.match.turnOrder[2];
		expect(client.owner).toBe('PLAYER10');
		client.dispose();
	}
});
it.each([1, 2, 3, 4])('assigns %i worms per player online', (wormsPerTeam) => {
	const seats = SEATS.slice(0, 3);
	const { config } = prepareMatch(3, { format: 'freeForAll', seats, wormsPerTeam }, undefined, 7);
	const { game } = createOnlineGame(config);
	const { match, worms } = game;
	expect(worms).toHaveLength(3 * wormsPerTeam);
	const ordered = match.turnOrder.map((id) => {
		const worm = worms.find((w) => w.id === id);
		assert.ok(worm);
		return worm;
	});
	for (const [i, w] of ordered.entries()) {
		match.activeWormId = w.id;
		expect(turnPlayerIndex(match)).toBe(i % 3);
		expect(w.color).toBe(ordered[i % 3].color);
	}
	if (wormsPerTeam === 1) return;
	ordered[1].alive = false;
	expect(nextLivingCursor(match, worms)).toBe(4);
	for (const [i, w] of ordered.entries()) {
		w.alive = i === 0 || i === 3 || i === 2;
		w.hp = i === 2 ? 100 : 60;
	}
	expect(timeoutResult(worms, 'freeForAll')).toBe(ordered[0].id);
	ordered[2].alive = false;
	expect(matchResult(worms, 'freeForAll')).toBe(ordered[0].id);
});
it('spawns four worms for each of sixteen players', () => {
	const { config } = prepareMatch(
		3,
		{ format: 'freeForAll', seats: [...SEATS], wormsPerTeam: 4 },
		undefined,
		7
	);
	const { game } = createOnlineGame(config);
	expect(game.worms).toHaveLength(64);
});
