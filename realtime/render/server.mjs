import { randomInt, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { isMatchClock } from '../../src/entities/Match/model/clock';
import { validWormCount } from '../../src/entities/Match/model/match';
import { parseTerrainSeed } from '../../src/entities/Terrain/model/seed';
import { isTerrainMode } from '../../src/entities/Terrain/model/terrainMode';
import { normalizePlayerName } from '../../src/entities/Worm/model/names';
import {
	isPartyFormat,
	MAX_MESSAGE_BYTES,
	parseClientMessage,
	ROOM_ALPHABET,
	SEATS,
} from '../../src/shared/realtime/protocol';
import { claimGuest, isExpired, ROOM_LIFETIME_MS, roomState, seatForToken } from '../src/lobby';
import { Authority } from './authority.mjs';
import { serveGame } from './static.mjs';

const rooms = new Map();
const sockets = new WebSocketServer({
	noServer: true,
	maxPayload: MAX_MESSAGE_BYTES,
	perMessageDeflate: false,
});
const allowed = (origin) =>
	!origin ||
	origin === process.env.RENDER_EXTERNAL_URL ||
	origin === (process.env.PLAY_ORIGIN ?? 'https://wjamaral.github.io') ||
	/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
function options(params) {
	const roster = Number(params.get('roster') ?? 3);
	const party = params.get('party') ?? undefined;
	const wormsPerTeam = params.has('wormsPerTeam') ? Number(params.get('wormsPerTeam')) : undefined;
	const seed = params.has('seed') ? parseTerrainSeed(params.get('seed')) : undefined;
	const terrainMode = params.get('terrainMode') ?? undefined;
	const clock =
		params.has('matchSeconds') || params.has('turnSeconds')
			? {
					matchSeconds: Number(params.get('matchSeconds')),
					turnSeconds: Number(params.get('turnSeconds')),
				}
			: undefined;
	if (
		![1, 2, 3].includes(roster) ||
		(party !== undefined && !isPartyFormat(party)) ||
		(wormsPerTeam !== undefined && (!party || !validWormCount(wormsPerTeam, party))) ||
		seed === null ||
		(terrainMode !== undefined && !isTerrainMode(terrainMode)) ||
		(clock && !isMatchClock(clock))
	)
		return null;
	return { roster, party, wormsPerTeam, seed, terrainMode, clock };
}
function send(ws, message) {
	if (ws?.readyState !== WebSocket.OPEN) return;
	if (ws.bufferedAmount > 2_000_000) return ws.terminate();
	ws.send(JSON.stringify(message));
}
function publish(room) {
	const state = roomState(room.lobby, [...room.clients.keys()]);
	for (const ws of room.clients.values()) send(ws, { type: 'ROOM_STATE', state });
}
function closeRoom(room) {
	rooms.delete(room.lobby.roomId);
	for (const ws of room.clients.values()) {
		send(ws, { type: 'ERROR', code: 'ROOM_EXPIRED' });
		ws.close(1000);
	}
}
function receive(room, seat, ws, m) {
	const { lobby, clients } = room;
	if (!m) return send(ws, { type: 'ERROR', code: 'INVALID_MESSAGE' });
	if (m.type === 'PING') return send(ws, { type: 'PONG', id: m.id });
	if (m.type === 'LEAVE') {
		if (room.game && clients.size === 1) return closeRoom(room);
		if (!room.game && seat === 'HOST') return closeRoom(room);
		if (!room.game) {
			if (lobby.party) delete lobby.players[seat];
			else delete lobby.guestToken;
			delete lobby.names[seat];
		}
		return ws.close(1000);
	}
	if (room.game) return room.game.receive(seat, m);
	if (m.type === 'SET_PLAYER_NAME') {
		const name = normalizePlayerName(m.name);
		if ((lobby.names[seat] ?? '') !== name) {
			lobby.names[seat] = name;
			publish(room);
		}
	}
	if (m.type !== 'START') return;
	if (seat !== 'HOST' || clients.size < 2)
		return send(ws, { type: 'ERROR', code: 'START_FORBIDDEN' });
	// One active world per free instance bounds memory even with a large terrain.
	if ([...rooms.values()].some((other) => other.game && !other.game.ended))
		return send(ws, { type: 'ERROR', code: 'SERVER_LIMIT' });
	const seats = SEATS.filter((s) => clients.has(s));
	room.game = new Authority(lobby, seats, (s, message) => send(clients.get(s), message));
	for (const [player, client] of clients)
		if (client.supportsSnapshot) room.game.snapshotSeats.add(player);
	lobby.matchStarted = true;
	lobby.expiresAt = Date.now() + ROOM_LIFETIME_MS;
	publish(room);
	for (const client of clients.values())
		send(client, { type: 'MATCH_PREPARE', config: room.game.config });
}
const server = createServer((req, res) => {
	const origin = req.headers.origin;
	const json = (status, data) => {
		res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
		res.end(JSON.stringify(data));
	};
	const error = (code, status = 400) => json(status, { error: { code } });
	if (!allowed(origin)) return error('ORIGIN_FORBIDDEN', 403);
	if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
	if (req.method === 'OPTIONS') {
		res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
		res.writeHead(204);
		return res.end();
	}
	const url = new URL(`http://localhost${req.url}`);
	if (req.method === 'GET' && url.pathname === '/health')
		return json(200, { ok: true, service: 'worms-js-render' });
	if ((req.method === 'GET' || req.method === 'HEAD') && serveGame(url.pathname, req, res)) return;
	if (req.method !== 'POST') return error('NOT_FOUND', 404);
	const token = randomUUID();
	if (url.pathname === '/rooms') {
		if (rooms.size >= 32) return error('SERVER_LIMIT', 429);
		const settings = options(url.searchParams);
		if (!settings) return error('INVALID_ROSTER');
		let roomId;
		do {
			roomId = Array.from({ length: 6 }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join(
				''
			);
		} while (rooms.has(roomId));
		const lobby = {
			...settings,
			roomId,
			hostToken: token,
			names: {},
			expiresAt: Date.now() + ROOM_LIFETIME_MS,
		};
		rooms.set(roomId, { lobby, clients: new Map() });
		return json(201, { roomId, token, seat: 'HOST' });
	}
	const id = /^\/rooms\/([A-Z0-9]{6})\/join$/.exec(url.pathname)?.[1];
	const room = rooms.get(id);
	if (!room || isExpired(room.lobby) || room.game) return error('ROOM_EXPIRED', 404);
	const lobby = claimGuest(room.lobby, token);
	if (!lobby) return error('ROOM_FULL', 409);
	room.lobby = lobby;
	json(200, { roomId: id, token, seat: seatForToken(lobby, token) });
});
server.on('upgrade', (req, socket, head) => {
	const id = /^\/rooms\/([A-Z0-9]{6})\/ws$/.exec(req.url)?.[1];
	const room = rooms.get(id);
	const protocols = req.headers['sec-websocket-protocol']?.split(/,\s*/);
	if (
		!room ||
		isExpired(room.lobby) ||
		!allowed(req.headers.origin) ||
		protocols?.[0] !== 'worms-lobby-v1' ||
		!protocols[1]?.startsWith('seat.')
	)
		return socket.destroy();
	const seat = seatForToken(room.lobby, protocols[1].slice(5));
	if (!seat || (room.game && !room.game.seats.includes(seat))) return socket.destroy();
	sockets.handleUpgrade(req, socket, head, (ws) => {
		const { clients, game } = room;
		clients.get(seat)?.close(1000);
		clients.set(seat, ws);
		ws.supportsSnapshot = protocols.includes('snapshot-v1');
		if (game) {
			if (ws.supportsSnapshot) game.snapshotSeats.add(seat);
			else game.snapshotSeats.delete(seat);
		}
		ws.on('error', () => ws.terminate());
		ws.on('close', () => {
			if (clients.get(seat) !== ws) return;
			clients.delete(seat);
			room.game?.disconnect(seat);
			if (!clients.size) room.emptyAt = Date.now();
			publish(room);
		});
		let since = Date.now(),
			count = 0;
		ws.on('message', (data, binary) => {
			if (clients.get(seat) !== ws || binary || ws.readyState !== WebSocket.OPEN) return;
			if (Date.now() - since >= 1000) {
				since = Date.now();
				count = 0;
			}
			if (++count > 120) return ws.close(1008);
			try {
				receive(room, seat, ws, parseClientMessage(data.toString()));
			} catch (err) {
				console.error(err);
				send(ws, { type: 'ERROR', code: 'PREPARE_FAILED' });
			}
		});
		send(ws, { type: 'CONNECTED', seat });
		publish(room);
		if (game) {
			send(ws, { type: 'MATCH_PREPARE', config: game.config, recovering: true });
			game.recover(seat);
		}
	});
});
setInterval(() => {
	const now = performance.now();
	for (const room of rooms.values()) {
		if (isExpired(room.lobby) || (!room.clients.size && Date.now() - room.emptyAt > 60000)) {
			closeRoom(room);
			continue;
		}
		if (!room.game) continue;
		try {
			room.game.advance(now);
		} catch (err) {
			console.error(err);
			closeRoom(room);
		}
		if (room.game.ended) room.lobby.expiresAt = Math.min(room.lobby.expiresAt, Date.now() + 60000);
	}
}, 1000 / 60);
server.listen(Number(process.env.PORT ?? 10000), process.env.LISTEN_HOST ?? '0.0.0.0', () =>
	console.log(`Listening on ${server.address().port}`)
);
