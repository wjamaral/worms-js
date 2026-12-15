import type { MatchClock } from '../../src/entities/Match/model/clock';
import type { PartyFormat } from '../../src/entities/Match/model/match';
import type { TerrainMode } from '../../src/entities/Terrain/model/terrainMode';
import {
	type PartyNames,
	type RoomState,
	SEATS,
	type Seat,
} from '../../src/shared/realtime/protocol';

export const ROOM_LIFETIME_MS = 30 * 60 * 1000;
export type Lobby = {
	roomId: string;
	expiresAt: number;
	hostToken: string;
	guestToken?: string;
	party?: PartyFormat;
	wormsPerTeam?: number;
	names?: PartyNames;
	players?: Partial<Record<Seat, string>>;
	roster?: number;
	clock?: MatchClock;
	seed?: number;
	terrainMode?: TerrainMode;
	matchStarted?: boolean;
};
export function isExpired(lobby: Lobby, now = Date.now()) {
	return now >= lobby.expiresAt;
}
export function seatForToken(lobby: Lobby, token: string | null): Seat | null {
	if (!token) return null;
	if (token === lobby.hostToken) return 'HOST';
	if (token === lobby.guestToken) return 'GUEST';
	if (lobby.party) return SEATS.find((seat) => lobby.players?.[seat] === token) ?? null;
	return null;
}
export function claimGuest(lobby: Lobby, token: string): Lobby | null {
	if (lobby.party) {
		const seat = SEATS.slice(1).find((candidate) => !lobby.players?.[candidate]);
		return seat ? { ...lobby, players: { ...lobby.players, [seat]: token } } : null;
	}
	return lobby.guestToken ? null : { ...lobby, guestToken: token };
}
export function roomState(lobby: Lobby, seats: Seat[]): RoomState {
	const hostConnected = seats.includes('HOST');
	const guestConnected = lobby.party
		? seats.some((seat) => seat !== 'HOST')
		: seats.includes('GUEST');
	const players = SEATS.filter((seat) => seats.includes(seat)).map((seat) => ({
		seat,
		...(lobby.names?.[seat] ? { name: lobby.names[seat] } : {}),
	}));
	return {
		roomId: lobby.roomId,
		players,
		...(lobby.party
			? {
					party: {
						format: lobby.party,
						wormsPerTeam: lobby.wormsPerTeam,
						connected: players.length,
						...(lobby.party === 'freeForAll' && lobby.names ? { names: lobby.names } : {}),
					},
				}
			: {}),
		roster: lobby.roster ?? 3,
		...(lobby.clock ? { clock: lobby.clock } : {}),
		matchStarted: !!lobby.matchStarted,
		expiresAt: lobby.expiresAt,
		hostConnected,
		guestConnected,
		full: lobby.party
			? Object.keys(lobby.players ?? {}).length >= SEATS.length - 1
			: !!lobby.guestToken,
		ready: hostConnected && guestConnected,
	};
}
