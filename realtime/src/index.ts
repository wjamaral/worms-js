import { DurableObject } from 'cloudflare:workers';
import { DEFAULT_MATCH_CLOCK, isMatchClock } from '../../src/entities/Match/model/clock';
import { validWormCount } from '../../src/entities/Match/model/match';
import { parseTerrainSeed } from '../../src/entities/Terrain/model/seed';
import { isTerrainMode } from '../../src/entities/Terrain/model/terrainMode';
import { normalizePlayerName } from '../../src/entities/Worm/model/names';
import {
	isPartyFormat,
	MAX_MESSAGE_BYTES,
	MAX_SIGNAL_BYTES,
	parseClientMessage,
	parseSignalMessage,
	ROOM_ALPHABET,
	ROOM_ID_PATTERN,
	SEATS,
	type Seat,
	type ServerMessage,
} from '../../src/shared/realtime/protocol';
import {
	claimGuest,
	isExpired,
	type Lobby,
	ROOM_LIFETIME_MS,
	roomState,
	seatForToken,
} from './lobby';

import {
	beginRecovery,
	type Coordinator,
	coordinate,
	prepareMatch,
	recoveryTimeout,
	stopMatch,
	suspendMatch,
} from './match';

type Env = { ROOMS: DurableObjectNamespace<GameRoom>; PLAY_ORIGIN?: string };
type Attachment = { seat: Seat; active: boolean };
const json = (data: unknown, status = 200) => Response.json(data, { status });
const error = (code: string, status: number) => json({ error: { code } }, status);
function randomToken() {
	return crypto.randomUUID() + crypto.randomUUID();
}
function randomRoomId() {
	// Rejection sampling avoids modulo bias for the readable alphabet.
	let id = '';
	while (id.length < 6) {
		const byte = crypto.getRandomValues(new Uint8Array(1))[0];
		if (byte < 256 - (256 % ROOM_ALPHABET.length)) id += ROOM_ALPHABET[byte % ROOM_ALPHABET.length];
	}
	return id;
}
function allowedOrigin(origin: string | null, playOrigin?: string) {
	if (!origin) return true; // CLI clients still require a seat credential.
	if (origin === 'https://worms-js-multiplayer.onrender.com') return true;
	if (origin === playOrigin || origin === 'https://ragna13377.github.io') return true;
	try {
		const url = new URL(origin);
		return (
			['http:', 'https:'].includes(url.protocol) &&
			['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
			url.origin === origin
		);
	} catch {
		return false;
	}
}
function roomClock(params: URLSearchParams) {
	if (!params.has('matchSeconds') && !params.has('turnSeconds')) return undefined;
	const clock = {
		matchSeconds: Number(params.get('matchSeconds') ?? DEFAULT_MATCH_CLOCK.matchSeconds),
		turnSeconds: Number(params.get('turnSeconds') ?? DEFAULT_MATCH_CLOCK.turnSeconds),
	};
	return isMatchClock(clock) ? clock : null;
}
function roomSeed(params: URLSearchParams) {
	const value = params.get('seed');
	return value === null ? undefined : parseTerrainSeed(value);
}
export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const origin = request.headers.get('Origin');
		if (!allowedOrigin(origin, env.PLAY_ORIGIN)) return error('ORIGIN_FORBIDDEN', 403);
		const url = new URL(request.url);
		let response: Response;
		const roster = url.searchParams.get('roster') ?? '3';
		const party = url.searchParams.get('party');
		if (url.pathname === '/rooms' && party !== null && !isPartyFormat(party))
			return error('INVALID_ROSTER', 400);
		if (url.pathname === '/rooms' && !['1', '2', '3'].includes(roster))
			return error('INVALID_ROSTER', 400);
		if (request.method === 'OPTIONS') {
			response = new Response(null, { status: 204 });
		} else if (url.pathname === '/health' && request.method === 'GET') {
			response = json({ ok: true, service: 'worms-js-lobby' });
		} else if (url.pathname === '/rooms' && request.method === 'POST') {
			const clock = roomClock(url.searchParams);
			if (clock === null) return error('INVALID_CLOCK', 400);
			const seed = roomSeed(url.searchParams);
			if (seed === null) return error('INVALID_SEED', 400);
			const terrainMode = url.searchParams.get('terrainMode');
			if (terrainMode !== null && !isTerrainMode(terrainMode))
				return error('INVALID_TERRAIN_MODE', 400);
			response = error('ROOM_ID_COLLISION', 503);
			for (let attempt = 0; attempt < 5; attempt++) {
				const roomId = randomRoomId();
				const createUrl = new URL(`https://room/${roomId}/create`);
				createUrl.searchParams.set('roster', roster);
				if (seed !== undefined) createUrl.searchParams.set('seed', String(seed));
				if (terrainMode) createUrl.searchParams.set('terrainMode', terrainMode);
				if (party) createUrl.searchParams.set('party', party);
				const worms = url.searchParams.get('wormsPerTeam');
				if (worms !== null) {
					if (!isPartyFormat(party) || !validWormCount(Number(worms), party))
						return error('INVALID_WORMS_PER_TEAM', 400);
					createUrl.searchParams.set('wormsPerTeam', worms);
				}
				if (clock) {
					createUrl.searchParams.set('matchSeconds', String(clock.matchSeconds));
					createUrl.searchParams.set('turnSeconds', String(clock.turnSeconds));
				}
				// Only the first lookup sets placement. Cloudflare may use a nearby region.
				response = await env.ROOMS.getByName(roomId, { locationHint: 'sam' }).fetch(
					new Request(createUrl, { method: 'POST' })
				);
				if (response.status !== 409) break;
			}
		} else {
			const match = /^\/rooms\/([^/]+)\/(join|ws)$/.exec(url.pathname);
			if (!match) response = error('NOT_FOUND', 404);
			else if (!ROOM_ID_PATTERN.test(match[1])) response = error('INVALID_ROOM_ID', 400);
			else if (
				(match[2] === 'join' && request.method !== 'POST') ||
				(match[2] === 'ws' && request.method !== 'GET')
			) {
				response = error('INVALID_REQUEST', 400);
			} else {
				response = await env.ROOMS.getByName(match[1]).fetch(
					new Request(`https://room/${match[1]}/${match[2]}${url.search}`, request)
				);
			}
		}
		if (response.status === 101) return response;
		const headers = new Headers(response.headers);
		if (origin) headers.set('Access-Control-Allow-Origin', origin);
		headers.set('Vary', 'Origin');
		headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
		headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
		headers.set('Cache-Control', 'no-store');
		return new Response(response.body, { status: response.status, headers });
	},
} satisfies ExportedHandler<Env>;

export class GameRoom extends DurableObject<Env> {
	private matchCache?: Coordinator;
	private persistedSequence = 0;
	private savedTicks: Partial<Coordinator['ticks']> = {};
	private async loadMatch() {
		if (this.matchCache) return this.matchCache;
		const stored = await this.ctx.storage.get<Coordinator>('match');
		if (!stored) return undefined;
		// Old deployed matches predate the committed log and cannot be replayed safely.
		if (stored.recoveryId === undefined) {
			stopMatch(stored, 'RECOVERY_FAILED');
			stored.history = [];
		} else if (!['ended', 'stopped'].includes(stored.phase))
			stored.history = [
				...(
					await this.ctx.storage.list<Coordinator['history'][number]>({ prefix: 'input:' })
				).values(),
			];
		else stored.history = [];
		this.persistedSequence = stored.serverSequence;
		this.savedTicks = { ...stored.ticks };
		this.matchCache = stored;
		return stored;
	}
	private attachment(ws: WebSocket): Attachment {
		return ws.deserializeAttachment() as Attachment;
	}
	private sockets() {
		return this.ctx
			.getWebSockets()
			.filter((ws) => this.attachment(ws)?.active && ws.readyState === WebSocket.OPEN);
	}
	private send(ws: WebSocket, message: ServerMessage) {
		ws.send(JSON.stringify(message));
	}
	private broadcast(message: ServerMessage) {
		for (const ws of this.sockets()) this.send(ws, message);
	}
	private publish(lobby: Lobby) {
		this.broadcast({
			type: 'ROOM_STATE',
			state: roomState(
				lobby,
				this.sockets().map((ws) => this.attachment(ws).seat)
			),
		});
	}
	private async saveMatch(match: Coordinator, lobby: Lobby) {
		// Small metadata on progress; each committed event is written once, separately.
		const { history, ...metadata } = match;
		const entries: Record<string, unknown> = { match: metadata };
		for (const e of history)
			if (e.serverSequence > this.persistedSequence)
				entries[`input:${String(e.serverSequence).padStart(6, '0')}`] = e;
		await this.ctx.storage.put(entries);
		this.matchCache = match;
		this.persistedSequence = match.serverSequence;
		this.savedTicks = { ...match.ticks };
		await this.ctx.storage.setAlarm(Math.min(lobby.expiresAt, match.deadline ?? lobby.expiresAt));
	}
	private async expire() {
		for (const ws of this.sockets()) {
			this.send(ws, { type: 'ERROR', code: 'ROOM_EXPIRED' });
			ws.serializeAttachment({ ...this.attachment(ws), active: false });
			ws.close(1000, 'Room expired');
		}
		await this.ctx.storage.deleteAll();
		this.matchCache = undefined;
		this.persistedSequence = 0;
		await this.ctx.storage.deleteAlarm();
	}
	private async liveLobby() {
		const lobby = await this.ctx.storage.get<Lobby>('lobby');
		if (lobby && isExpired(lobby)) {
			await this.expire();
			return undefined;
		}
		return lobby;
	}
	async fetch(request: Request): Promise<Response> {
		// Serialize reservations/upgrades, including all storage awaits and reconnect replacement.
		return this.ctx.blockConcurrencyWhile(async () => {
			const url = new URL(request.url);
			const [, roomId, action] = url.pathname.split('/');
			let lobby = await this.liveLobby();
			if (action === 'create') {
				if (lobby) return error('ROOM_EXISTS', 409);
				const party = url.searchParams.get('party');
				const clock = roomClock(url.searchParams);
				if (clock === null) return error('INVALID_CLOCK', 400);
				const seed = roomSeed(url.searchParams);
				if (seed === null) return error('INVALID_SEED', 400);
				const terrainMode = url.searchParams.get('terrainMode');
				if (terrainMode !== null && !isTerrainMode(terrainMode))
					return error('INVALID_TERRAIN_MODE', 400);
				lobby = {
					roomId,
					hostToken: randomToken(),
					expiresAt: Date.now() + ROOM_LIFETIME_MS,
					roster: Number(url.searchParams.get('roster') ?? 3),
					...(isPartyFormat(party) ? { party } : {}),
					...(party && url.searchParams.has('wormsPerTeam')
						? { wormsPerTeam: Number(url.searchParams.get('wormsPerTeam')) }
						: {}),
					...(clock ? { clock } : {}),
					...(seed === undefined ? {} : { seed }),
					...(terrainMode ? { terrainMode } : {}),
				};
				await this.ctx.storage.put('lobby', lobby);
				await this.ctx.storage.setAlarm(lobby.expiresAt);
				return json({ roomId, token: lobby.hostToken, seat: 'HOST' }, 201);
			}
			if (!lobby) return error('ROOM_NOT_FOUND', 404);
			if (action === 'join') {
				if (lobby.matchStarted) return error('MATCH_ALREADY_STARTED', 409);
				const token = randomToken();
				const updated = claimGuest(lobby, token);
				if (!updated) return error('ROOM_FULL', 409);
				await this.ctx.storage.put('lobby', updated);
				this.publish(updated);
				return json({ roomId, token, seat: seatForToken(updated, token) });
			}
			if (action !== 'ws' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
				return error('INVALID_REQUEST', 400);
			// Browser WebSockets cannot set Authorization. The credential is supplied as a
			// subprotocol, never in URLs, invite links or access-log query strings.
			const protocols =
				request.headers
					.get('Sec-WebSocket-Protocol')
					?.split(',')
					.map((s) => s.trim()) ?? [];
			const token = protocols.find((p) => p.startsWith('seat.'))?.slice(5) ?? null;
			const seat = seatForToken(lobby, token);
			if (!seat) return error('INVALID_TOKEN', 401);
			if (!protocols.includes('worms-lobby-v1')) return error('INVALID_PROTOCOL', 400);
			const match = await this.loadMatch();
			if (match) {
				const timedOut = recoveryTimeout(match);
				if (timedOut.length) {
					for (const m of timedOut) this.broadcast(m);
					await this.saveMatch(match, lobby);
				}
			}
			if (match?.config.party && !match.config.party.seats.includes(seat))
				return error('INVALID_TOKEN', 401);
			if (match && ['ended', 'stopped'].includes(match.phase)) return error('MATCH_FINISHED', 409);
			const wasConnected = this.sockets().some((ws) => this.attachment(ws).seat === seat);
			for (const ws of this.sockets()) {
				if (this.attachment(ws).seat === seat) {
					ws.serializeAttachment({ seat, active: false });
					ws.close(1000, 'Seat reconnected');
				}
			}
			const pair = new WebSocketPair();
			this.ctx.acceptWebSocket(pair[1]);
			pair[1].serializeAttachment({ seat, active: true } satisfies Attachment);
			this.send(pair[1], { type: 'CONNECTED', seat });
			if (!wasConnected) this.broadcast({ type: 'PLAYER_JOINED', seat });
			this.publish(lobby);
			if (match) {
				// A new connection may arrive before the old close callback (page refresh).
				for (const m of suspendMatch(match, 'OPPONENT_DISCONNECTED')) this.broadcast(m);
				this.send(pair[1], { type: 'MATCH_PREPARE', config: match.config, recovering: true });
				if (this.sockets().length === (match.config.party?.seats.length ?? 2))
					for (const m of beginRecovery(match)) this.broadcast(m);
				await this.saveMatch(match, lobby);
			}
			return new Response(null, {
				status: 101,
				webSocket: pair[0],
				headers: { 'Sec-WebSocket-Protocol': 'worms-lobby-v1' },
			});
		});
	}
	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
		return this.ctx.blockConcurrencyWhile(async () => {
			const lobby = await this.liveLobby();
			if (!lobby || !this.attachment(ws)?.active) return;
			const size =
				typeof message === 'string'
					? new TextEncoder().encode(message).byteLength
					: message.byteLength;
			const signal = typeof message === 'string' ? parseSignalMessage(message) : null;
			if (size > (signal ? MAX_SIGNAL_BYTES : MAX_MESSAGE_BYTES)) {
				this.send(ws, { type: 'ERROR', code: 'MESSAGE_TOO_LARGE' });
				ws.close(1009, 'Message too large');
				return;
			}
			const parsed = typeof message === 'string' ? parseClientMessage(message) : null;
			if (!parsed) {
				this.send(ws, { type: 'ERROR', code: 'INVALID_MESSAGE' });
				return;
			}
			const seat = this.attachment(ws).seat;
			if (parsed.type === 'SIGNAL') {
				if (lobby.party) return;
				if (
					(parsed.signal.kind === 'offer' && seat !== 'HOST') ||
					(parsed.signal.kind === 'answer' && seat !== 'GUEST')
				) {
					this.send(ws, { type: 'ERROR', code: 'INVALID_MESSAGE' });
					return;
				}
				for (const peer of this.sockets())
					if (this.attachment(peer).seat !== seat) this.send(peer, { ...parsed, from: seat });
				return;
			}
			if (parsed.type === 'PING') {
				this.send(ws, { type: 'PONG', id: parsed.id });
				return;
			}
			if (parsed.type === 'SET_PLAYER_NAME') {
				if (lobby.matchStarted) return;
				lobby.names ??= {};
				const name = normalizePlayerName(parsed.name);
				if ((lobby.names[seat] ?? '') === name) return;
				if (name) lobby.names[seat] = name;
				else delete lobby.names[seat];
				await this.ctx.storage.put('lobby', lobby);
				this.publish(lobby);
				return;
			}
			if (parsed.type === 'LEAVE') {
				if (seat === 'HOST' && !lobby.matchStarted) {
					await this.expire();
					return;
				}
				if (!lobby.matchStarted) {
					if (lobby.names) delete lobby.names[seat];
					if (lobby.party && lobby.players) delete lobby.players[seat];
					else delete lobby.guestToken;
					await this.ctx.storage.put('lobby', lobby);
				}
				const match = await this.loadMatch();
				if (match && !['ended', 'stopped'].includes(match.phase)) {
					for (const m of stopMatch(match, 'OPPONENT_LEFT')) this.broadcast(m);
					await this.saveMatch(match, lobby);
				}
				ws.serializeAttachment({ seat, active: false });
				ws.close(1000, 'Player left');
				this.broadcast({ type: 'PLAYER_LEFT', seat });
				this.publish(lobby);
				return;
			}
			if (parsed.type === 'PING_PEER') {
				for (const peer of this.sockets())
					if (this.attachment(peer).seat !== seat)
						this.send(peer, { type: 'PEER_MESSAGE', from: seat, value: parsed.value });
				return;
			}
			if (parsed.type === 'START') {
				if (
					seat !== 'HOST' ||
					lobby.matchStarted ||
					!roomState(
						lobby,
						this.sockets().map((s) => this.attachment(s).seat)
					).ready
				) {
					this.send(ws, { type: 'ERROR', code: 'START_FORBIDDEN' });
					return;
				}
				const seats = new Set(this.sockets().map((socket) => this.attachment(socket).seat));
				const roster = SEATS.filter((candidate) => seats.has(candidate));
				const party = lobby.party
					? {
							format: lobby.party,
							wormsPerTeam: lobby.wormsPerTeam,
							seats: roster,
							...(lobby.names
								? { names: roster.map((player) => lobby.names?.[player] ?? '') }
								: {}),
						}
					: undefined;
				const match = prepareMatch(
					lobby.roster ?? 3,
					party,
					lobby.clock,
					lobby.seed,
					lobby.terrainMode
				);
				if (!party && lobby.names) {
					match.config.classicNames = [lobby.names.HOST ?? '', lobby.names.GUEST ?? ''];
				}
				lobby.matchStarted = true;
				lobby.expiresAt = Date.now() + ROOM_LIFETIME_MS;
				await this.ctx.storage.put({ lobby, match });
				this.matchCache = match;
				this.persistedSequence = 0;
				this.savedTicks = { ...match.ticks };
				await this.ctx.storage.setAlarm(lobby.expiresAt);
				this.publish(lobby);
				this.broadcast({ type: 'MATCH_PREPARE', config: match.config });
				return;
			}
			const match = await this.loadMatch();
			if (!match) {
				this.send(ws, { type: 'ERROR', code: 'INVALID_MATCH' });
				return;
			}
			try {
				const messages = coordinate(match, seat, parsed);
				if (parsed.type === 'PROGRESS' && match.config.party && match.phase === 'playing') {
					// Broadcast every update, but snapshot all seats together every half second.
					// Progress changes neither the committed input log nor the alarm deadline.
					if (parsed.logicalTick - (this.savedTicks[seat] ?? 0) >= 30) {
						const { history: _history, ...metadata } = match;
						await this.ctx.storage.put({ match: metadata });
						this.savedTicks = { ...match.ticks };
					}
				} else await this.saveMatch(match, lobby);
				for (const m of messages) this.broadcast(m);
			} catch (e) {
				this.send(ws, { type: 'ERROR', code: e instanceof Error ? e.message : 'INVALID_MESSAGE' });
			}
		});
	}
	async webSocketClose(ws: WebSocket) {
		return this.ctx.blockConcurrencyWhile(() => this.closeSocket(ws));
	}
	private async closeSocket(ws: WebSocket) {
		const attachment = this.attachment(ws);
		// A peer may close without a status (1005) or disappear (1006). Those
		// received-only codes cannot be echoed in a WebSocket close frame.
		ws.close(1000, 'Lobby connection closed');
		if (!attachment?.active) return;
		ws.serializeAttachment({ ...attachment, active: false });
		const lobby = await this.liveLobby();
		if (!lobby) return;
		if (this.sockets().some((socket) => this.attachment(socket).seat === attachment.seat)) return;
		const match = await this.loadMatch();
		if (match && !['ended', 'stopped'].includes(match.phase)) {
			for (const m of suspendMatch(match, 'OPPONENT_DISCONNECTED')) this.broadcast(m);
			await this.saveMatch(match, lobby);
		}
		this.broadcast({ type: 'PLAYER_LEFT', seat: attachment.seat });
		this.publish(lobby);
	}
	async webSocketError(ws: WebSocket) {
		await this.webSocketClose(ws);
	}
	async alarm() {
		return this.ctx.blockConcurrencyWhile(async () => {
			const lobby = await this.liveLobby();
			if (!lobby) return;
			const match = await this.loadMatch();
			if (match) {
				for (const m of recoveryTimeout(match)) this.broadcast(m);
				await this.saveMatch(match, lobby);
			} else await this.ctx.storage.setAlarm(lobby.expiresAt);
		});
	}
}
