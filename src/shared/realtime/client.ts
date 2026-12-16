import { isMatchClock, type MatchClock } from '../../entities/Match/model/clock';
import { type PartyFormat, validWormCount } from '../../entities/Match/model/match';
import { isTerrainMode, type TerrainMode } from '../../entities/Terrain/model/terrainMode';
import { type PeerMessage, PeerTransport } from './peer';
import {
	type ClientMessage,
	isPartyFormat,
	isSeat,
	MAX_LOBBY_SNAPSHOT_BYTES,
	MAX_MESSAGE_BYTES,
	ONLINE,
	type OnlineConfig,
	onlineWorldWidth,
	parseSignalMessage,
	ROOM_ID_PATTERN,
	type RoomCredential,
	type RoomState,
	SEATS,
	type ServerMessage,
	validChange,
	validPeerProgress,
	validPlayerName,
	validTick,
} from './protocol';

export type LobbyView = {
	status: 'idle' | 'connecting' | 'connected' | 'disconnected';
	credential?: RoomCredential;
	room?: RoomState;
	error?: string;
	peerMessage?: string;
	match?: OnlineConfig;
	ping?: number;
	serverPing?: number;
	peerPing?: number;
	transport?: 'p2p' | 'websocket-fallback';
};
export function parseServerMessage(raw: string): ServerMessage | null {
	const size = new TextEncoder().encode(raw).byteLength;
	if (size > ONLINE.maxRecoveryBytes) return null;
	try {
		const message = JSON.parse(raw);
		if (!message || typeof message !== 'object') return null;
		const snapshot = message.type === 'RECOVERY_BEGIN' && typeof message.snapshot === 'string';
		if (!snapshot && size > 24000) return null;
		if (message.type === 'SIGNAL') {
			const { from, ...signal } = message;
			return isSeat(from) && parseSignalMessage(JSON.stringify(signal)) ? message : null;
		}
		if (
			!snapshot &&
			message.type !== 'RECOVERY_LOG' &&
			size >
				(message.type === 'ROOM_STATE' || message.type === 'MATCH_PREPARE'
					? MAX_LOBBY_SNAPSHOT_BYTES
					: MAX_MESSAGE_BYTES)
		)
			return null;
		switch (message.type) {
			case 'PEER_PROGRESS': {
				const { from, ...progress } = message;
				return isSeat(from) && validPeerProgress(progress) ? message : null;
			}
			case 'RECOVERY_FLUSH':
				return typeof message.matchId === 'string' ? message : null;
			case 'MIRROR_ACK':
				return typeof message.matchId === 'string' && validTick(message.serverSequence)
					? message
					: null;
			case 'PONG':
				return validTick(message.id) ? message : null;
			case 'MATCH_SUSPENDED':
				return typeof message.matchId === 'string' &&
					typeof message.reason === 'string' &&
					Number.isFinite(message.deadline)
					? message
					: null;
			case 'RECOVERY_BEGIN':
				return typeof message.matchId === 'string' &&
					validTick(message.recoveryId) &&
					validTick(message.targetTick) &&
					message.targetTick <= ONLINE.maxMatchTicks &&
					validTick(message.serverSequence) &&
					validTick(message.eventCount) &&
					message.eventCount <= ONLINE.maxHistoryEvents &&
					message.serverSequence <= ONLINE.maxHistoryEvents &&
					(snapshot
						? message.eventCount === 0 && message.snapshot.length > 0
						: message.snapshot === undefined && message.eventCount === message.serverSequence) &&
					validTick(message.clientSequences?.HOST) &&
					validTick(message.clientSequences?.GUEST)
					? message
					: null;
			case 'RECOVERY_LOG':
				return typeof message.matchId === 'string' &&
					validTick(message.recoveryId) &&
					validTick(message.offset) &&
					message.offset <= ONLINE.maxHistoryEvents &&
					Array.isArray(message.events) &&
					message.events.length <= ONLINE.recoveryChunkEvents &&
					message.events.every((e: unknown) => {
						if (!e || typeof e !== 'object' || !('type' in e) || e.type !== 'INPUT_COMMIT')
							return false;
						const parsed = parseServerMessage(JSON.stringify(e));
						return parsed?.type === 'INPUT_COMMIT' && parsed.matchId === message.matchId;
					})
					? message
					: null;
			case 'RECOVERY_REPLAY':
				return typeof message.matchId === 'string' && validTick(message.recoveryId)
					? message
					: null;
			case 'RECOVERY_GO':
				return typeof message.matchId === 'string' &&
					validTick(message.recoveryId) &&
					validTick(message.targetTick) &&
					message.targetTick <= ONLINE.maxMatchTicks &&
					typeof message.ended === 'boolean'
					? message
					: null;
			case 'MATCH_PREPARE': {
				const c = message.config;
				return c &&
					(c.authoritative === undefined || typeof c.authoritative === 'boolean') &&
					typeof c.matchId === 'string' &&
					/^[a-f0-9-]{36}$/.test(c.matchId) &&
					Number.isInteger(c.seed) &&
					c.seed >= 0 &&
					c.seed <= 0xffffffff &&
					(c.terrainMode === undefined || isTerrainMode(c.terrainMode)) &&
					[1, 2, 3].includes(c.roster) &&
					(c.clock === undefined || isMatchClock(c.clock)) &&
					(c.classicNames === undefined ||
						(Array.isArray(c.classicNames) &&
							c.classicNames.length === 2 &&
							c.classicNames.every(validPlayerName))) &&
					(c.party === undefined ||
						(isPartyFormat(c.party?.format) &&
							(c.party.wormsPerTeam === undefined ||
								validWormCount(c.party.wormsPerTeam, c.party.format)) &&
							Array.isArray(c.party.seats) &&
							c.party.seats.length >= 2 &&
							c.party.seats.length <= SEATS.length &&
							c.party.seats[0] === 'HOST' &&
							new Set(c.party.seats).size === c.party.seats.length &&
							c.party.seats.every(isSeat) &&
							(c.party.names === undefined ||
								(Array.isArray(c.party.names) &&
									c.party.names.length === c.party.seats.length &&
									c.party.names.every(validPlayerName))))) &&
					c.worldWidth === onlineWorldWidth(c.roster, c.party) &&
					c.worldHeight === ONLINE.worldHeight &&
					(message.recovering === undefined || typeof message.recovering === 'boolean')
					? message
					: null;
			}
			case 'MATCH_GO':
				return typeof message.matchId === 'string' ? message : null;
			case 'MATCH_STOP':
				return typeof message.matchId === 'string' && typeof message.code === 'string'
					? message
					: null;
			case 'PROGRESS':
				return typeof message.matchId === 'string' &&
					validTick(message.hostTick) &&
					validTick(message.guestTick) &&
					(message.minTick === undefined || validTick(message.minTick))
					? message
					: null;
			case 'INPUT_COMMIT':
				return typeof message.matchId === 'string' &&
					isSeat(message.seat) &&
					validTick(message.serverSequence) &&
					message.serverSequence > 0 &&
					validTick(message.effectiveTick) &&
					validTick(message.turnIndex) &&
					validChange(message.change)
					? message
					: null;
			case 'CHECKPOINT_OK':
				return typeof message.matchId === 'string' &&
					typeof message.checkpointId === 'string' &&
					/^[a-f0-9]{8}$/.test(message.hash) &&
					validTick(message.logicalTick) &&
					validTick(message.turnIndex)
					? message
					: null;
			case 'CONNECTED':
			case 'PLAYER_JOINED':
			case 'PLAYER_LEFT':
				return isSeat(message.seat) ? message : null;
			case 'ERROR':
				return typeof message.code === 'string' ? message : null;
			case 'PEER_MESSAGE':
				return isSeat(message.from) &&
					typeof message.value === 'string' &&
					message.value.length <= 160
					? message
					: null;
			case 'ROOM_STATE': {
				const state = message.state;
				return state &&
					ROOM_ID_PATTERN.test(state.roomId) &&
					['hostConnected', 'guestConnected', 'ready', 'full'].every(
						(key) => typeof state[key] === 'boolean'
					) &&
					Number.isFinite(state.expiresAt) &&
					(state.party?.wormsPerTeam === undefined ||
						validWormCount(state.party.wormsPerTeam, state.party.format)) &&
					(state.clock === undefined || isMatchClock(state.clock)) &&
					(state.players === undefined ||
						(Array.isArray(state.players) &&
							state.players.length <= (state.party ? SEATS.length : 2) &&
							state.players.every(
								(player: unknown) =>
									player &&
									typeof player === 'object' &&
									'seat' in player &&
									isSeat(player.seat) &&
									(!('name' in player) || validPlayerName(player.name))
							) &&
							new Set(state.players.map((player: { seat: unknown }) => player.seat)).size ===
								state.players.length))
					? message
					: null;
			}
			default:
				return null;
		}
	} catch {
		return null;
	}
}
export type LobbyProvider = 'cloudflare' | 'render';
const renderUrl =
	process.env.NEXT_PUBLIC_RENDER_URL?.replace(/\/$/, '') ||
	(process.env.NODE_ENV === 'development'
		? 'http://127.0.0.1:10000'
		: 'https://worms-js-multiplayer.onrender.com');
export function inviteProvider(params: URLSearchParams): LobbyProvider {
	// Invitations from the original Cloudflare lobby only included the room ID.
	return params.get('server') === 'render' ? 'render' : 'cloudflare';
}
export function inviteUrl(currentUrl: string, roomId: string, provider: LobbyProvider = 'render') {
	const url = new URL(currentUrl);
	url.search = '';
	url.hash = '';
	url.searchParams.set('room', roomId);
	url.searchParams.set('server', provider);
	return url.toString();
}
export class LobbyClient {
	provider: LobbyProvider = 'render';
	peer?: PeerTransport;
	private peerListeners = new Set<(message: PeerMessage) => void>();
	onPeerMessage(listener: (message: PeerMessage) => void) {
		this.peerListeners.add(listener);
		return () => {
			this.peerListeners.delete(listener);
		};
	}
	private ensurePeer() {
		if (this.provider === 'render') return;
		const seat = this.view.credential?.seat;
		if (
			this.peer ||
			(seat !== 'HOST' && seat !== 'GUEST') ||
			this.view.room?.party ||
			this.view.match?.party ||
			typeof RTCPeerConnection === 'undefined'
		)
			return;
		this.peer = new PeerTransport(
			seat,
			(m) => this.send(m),
			(m) => {
				for (const listener of this.peerListeners) listener(m);
			},
			() => {
				const transport = this.peer?.state === 'p2p' ? 'p2p' : 'websocket-fallback';
				const peerPing = this.peer?.latency.rtt;
				this.emit({
					transport,
					peerPing,
					ping:
						transport === 'p2p'
							? peerPing === undefined
								? undefined
								: Math.round(peerPing)
							: this.view.serverPing === undefined
								? undefined
								: Math.round(this.view.serverPing),
				});
			}
		);
	}
	resetPeer() {
		this.peer?.dispose();
		this.peer = undefined;
		this.emit({ transport: 'websocket-fallback', peerPing: undefined, ping: this.view.serverPing });
	}
	private socket?: WebSocket;
	private generation = 0;
	private pingTimer?: ReturnType<typeof setInterval>;
	private connectTimer?: ReturnType<typeof setTimeout>;
	private retryTimer?: ReturnType<typeof setTimeout>;
	private pingId = 0;
	private pendingPing?: { id: number; at: number };
	private retryDeadline = 0;
	private retryAttempts = 0;
	private terminal = false;
	private view: LobbyView = { status: 'idle' };
	private listeners = new Set<(view: LobbyView) => void>();
	private messageListeners = new Set<(message: ServerMessage) => void>();
	constructor(private readonly update: (view: LobbyView) => void = () => {}) {}
	get snapshot() {
		return this.view;
	}
	subscribe(listener: (view: LobbyView) => void) {
		this.listeners.add(listener);
		listener(this.view);
		return () => {
			this.listeners.delete(listener);
		};
	}
	onMessage(listener: (message: ServerMessage) => void) {
		this.messageListeners.add(listener);
		return () => {
			this.messageListeners.delete(listener);
		};
	}
	send(message: ClientMessage) {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
	}
	leave() {
		this.send({ type: 'LEAVE' });
		if (this.view.credential) {
			try {
				sessionStorage.removeItem(this.storageKey(this.view.credential.roomId));
			} catch {}
		}
		this.disconnect();
		this.view = { status: 'idle' };
		this.emit({});
	}
	private emit(change: Partial<LobbyView>) {
		this.view = { ...this.view, ...change };
		this.update(this.view);
		for (const listener of this.listeners) listener(this.view);
	}
	private backend() {
		if (this.provider === 'render') {
			return renderUrl === 'same-origin' ? window.location.origin : renderUrl;
		}
		const configured = process.env.NEXT_PUBLIC_REALTIME_URL;
		if (configured) return configured.replace(/\/$/, '');
		if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname))
			return 'http://127.0.0.1:8787';
		return 'https://worms-js-realtime.worms-js-realtime.workers.dev';
	}
	private storageKey(roomId: string) {
		return `worms-lobby:${this.backend()}:${roomId}`;
	}
	private saved(roomId: string): RoomCredential | undefined {
		try {
			const value = JSON.parse(sessionStorage.getItem(this.storageKey(roomId)) ?? 'null');
			if (value?.roomId === roomId && typeof value.token === 'string' && isSeat(value.seat))
				return value;
		} catch {
			/* Storage may be unavailable; connection still works for this page. */
		}
		return undefined;
	}
	private async reserve(path: string): Promise<RoomCredential> {
		const response = await fetch(`${this.backend()}${path}`, {
			method: 'POST',
			signal: AbortSignal.timeout(this.provider === 'render' ? 90000 : ONLINE.connectTimeoutMs),
		});
		if (response.status === 429) throw new Error('SERVER_LIMIT');
		if (response.status >= 500) throw new Error('SERVER_UNAVAILABLE');
		const data = await response.json();
		if (!response.ok) throw new Error(data.error?.code ?? 'REQUEST_FAILED');
		if (!ROOM_ID_PATTERN.test(data.roomId) || typeof data.token !== 'string' || !isSeat(data.seat))
			throw new Error('INVALID_RESPONSE');
		return data;
	}
	private async enter(
		roomId?: string,
		roster = 3,
		party?: PartyFormat,
		clock?: MatchClock,
		seed?: number,
		terrainMode?: TerrainMode,
		wormsPerTeam?: number
	) {
		if (this.view.status === 'connecting') return;
		this.disconnect();
		this.terminal = false;
		this.retryDeadline = 0;
		this.retryAttempts = 0;
		const generation = this.generation;
		this.view = { status: 'connecting' };
		this.update(this.view);
		for (const listener of this.listeners) listener(this.view);
		try {
			if (roomId && !ROOM_ID_PATTERN.test(roomId)) throw new Error('INVALID_ROOM_ID');
			const params = new URLSearchParams({ roster: String(roster) });
			if (party) params.set('party', party);
			if (party && wormsPerTeam !== undefined) params.set('wormsPerTeam', String(wormsPerTeam));
			if (seed !== undefined) params.set('seed', String(seed));
			if (terrainMode && terrainMode !== 'pangea') params.set('terrainMode', terrainMode);
			if (clock) {
				params.set('matchSeconds', String(clock.matchSeconds));
				params.set('turnSeconds', String(clock.turnSeconds));
			}
			const credential = roomId
				? (this.saved(roomId) ?? (await this.reserve(`/rooms/${roomId}/join`)))
				: await this.reserve(`/rooms?${params}`);
			if (generation !== this.generation) return;
			try {
				sessionStorage.setItem(this.storageKey(credential.roomId), JSON.stringify(credential));
			} catch {
				/* Ephemeral in-memory credential remains usable. */
			}
			this.connectRoom(credential);
		} catch (error) {
			if (generation === this.generation)
				this.emit({
					status: 'disconnected',
					error: error instanceof Error ? error.message : 'CONNECTION_FAILED',
				});
		}
	}
	createRoom(
		roster = 3,
		party?: PartyFormat,
		clock?: MatchClock,
		seed?: number,
		terrainMode?: TerrainMode,
		wormsPerTeam?: number
	) {
		return this.enter(undefined, roster, party, clock, seed, terrainMode, wormsPerTeam);
	}
	joinRoom(roomId: string) {
		return this.enter(roomId.trim().toUpperCase());
	}
	connectRoom(credential: RoomCredential) {
		const url = new URL(`${this.backend()}/rooms/${credential.roomId}/ws`);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		const protocols = ['worms-lobby-v1', `seat.${credential.token}`];
		if (this.provider === 'render' && typeof DecompressionStream !== 'undefined')
			protocols.push('snapshot-v1');
		const socket = new WebSocket(url, protocols);
		let lastResponse = performance.now();
		this.socket = socket;
		this.emit({ credential, error: undefined });
		this.connectTimer = setTimeout(() => {
			if (this.socket !== socket || this.view.status === 'connected') return;
			this.emit({ error: this.view.match ? undefined : 'SERVER_UNAVAILABLE' });
			socket.close();
		}, ONLINE.connectTimeoutMs);
		socket.onmessage = (event) => {
			if (this.socket !== socket) return;
			const message = typeof event.data === 'string' ? parseServerMessage(event.data) : null;
			if (!message) {
				this.emit({ error: 'INVALID_RESPONSE' });
				return;
			}
			lastResponse = performance.now();
			if (message.type === 'MATCH_PREPARE') this.emit({ match: message.config });
			if (message.type === 'SIGNAL') {
				this.ensurePeer();
				this.peer?.accept(message, message.from);
			}
			if (message.type === 'PLAYER_LEFT') this.resetPeer();
			if (message.type === 'ROOM_STATE' && message.state.ready && !message.state.party)
				this.ensurePeer();
			for (const listener of this.messageListeners) listener(message);
			if (message.type === 'MATCH_SUSPENDED') this.resetPeer();
			if (message.type === 'RECOVERY_FLUSH') {
				this.resetPeer();
				this.ensurePeer();
			}
			if (
				(message.type === 'MATCH_GO' || message.type === 'RECOVERY_GO') &&
				message.direct !== true
			)
				this.peer?.fallback();
			if (message.type === 'CONNECTED') {
				clearTimeout(this.connectTimer);
				this.emit({ status: 'connected' });
				const ping = () => {
					if (this.socket !== socket) return;
					// A half-open socket can survive a laptop sleep without firing close.
					if (
						this.view.match?.authoritative &&
						!this.terminal &&
						performance.now() - lastResponse > ONLINE.peerTimeoutMs
					) {
						this.retryConnection();
						return;
					}
					this.pingId = (this.pingId + 1) % 1000000;
					this.pendingPing = {
						id: this.pingId,
						at: performance.now(),
					};
					this.send({ type: 'PING', id: this.pingId });
				};
				ping();
				clearInterval(this.pingTimer);
				this.pingTimer = setInterval(ping, ONLINE.pingMs);
			}
			if (message.type === 'PONG' && message.id === this.pendingPing?.id) {
				const rtt = Math.max(0, performance.now() - this.pendingPing.at);
				this.pendingPing = undefined;
				const serverPing =
					this.view.serverPing === undefined ? rtt : this.view.serverPing * 0.7 + rtt * 0.3;
				this.emit({
					serverPing,
					ping:
						this.view.transport === 'p2p'
							? this.view.peerPing === undefined
								? undefined
								: Math.round(this.view.peerPing)
							: Math.round(serverPing),
				});
			}
			if (message.type === 'RECOVERY_GO') {
				this.retryDeadline = 0;
				this.retryAttempts = 0;
			}
			if (
				message.type === 'MATCH_STOP' ||
				(message.type === 'CHECKPOINT_OK' && message.checkpointId === 'end') ||
				(message.type === 'RECOVERY_GO' && message.ended)
			)
				this.terminal = true;
			if (message.type === 'ROOM_STATE') this.emit({ room: message.state });
			if (message.type === 'PEER_MESSAGE') this.emit({ peerMessage: message.value });
			if (message.type === 'ERROR') this.emit({ error: message.code });
		};
		socket.onerror = () => {
			if (this.socket === socket && !this.view.match) this.emit({ error: 'SERVER_UNAVAILABLE' });
		};
		socket.onclose = () => {
			if (this.socket !== socket) return;
			if (this.view.match && !this.terminal) return this.retryConnection();
			clearInterval(this.pingTimer);
			clearTimeout(this.connectTimer);
			this.pendingPing = undefined;
			this.resetPeer();
			this.emit({ status: 'disconnected', ping: undefined });
			if (!this.terminal) this.emit({ error: this.view.error ?? 'SERVER_UNAVAILABLE' });
		};
	}
	retryConnection() {
		if (!this.view.match || this.terminal || this.retryTimer !== undefined) return;
		this.disconnect();
		this.emit({ status: 'disconnected', ping: undefined });
		this.retryDeadline ||= Date.now() + ONLINE.reconnectGraceMs;
		if (++this.retryAttempts > ONLINE.maxReconnectAttempts || Date.now() >= this.retryDeadline) {
			this.emit({ error: 'RECOVERY_FAILED' });
			return;
		}
		this.retryTimer = setTimeout(() => this.reconnect(), Math.min(4000, 500 * this.retryAttempts));
	}
	pingPeer() {
		if (this.socket?.readyState === WebSocket.OPEN)
			this.socket.send(JSON.stringify({ type: 'PING_PEER', value: 'hello' }));
	}
	reconnect() {
		if (this.view.status === 'connecting') return;
		if (this.view.credential) {
			const credential = this.view.credential;
			this.disconnect();
			this.emit({ status: 'connecting', room: undefined, error: undefined });
			this.connectRoom(credential);
		}
	}
	disconnect() {
		this.resetPeer();
		clearInterval(this.pingTimer);
		clearTimeout(this.connectTimer);
		clearTimeout(this.retryTimer);
		this.retryTimer = undefined;
		this.pendingPing = undefined;
		this.generation++;
		const socket = this.socket;
		this.socket = undefined;
		socket?.close(1000, 'Left lobby');
	}
}
