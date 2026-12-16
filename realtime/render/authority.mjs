import { gzipSync } from 'node:zlib';
import { InputTimeline } from '../../src/shared/realtime/inputTimeline';
import { createOnlineGame, ownerOf, stepOnline } from '../../src/shared/realtime/onlineMatch';
import { ONLINE } from '../../src/shared/realtime/protocol';
import { stateHash } from '../../src/shared/realtime/stateHash';
import { prepareMatch } from '../src/match';

// Only the server advances this clock. A browser can replay any prefix of the
// ordered log, but never simulate beyond the latest published tick.
export class Authority {
	timeline = new InputTimeline();
	history = [];
	sequences = { HOST: 0, GUEST: 0 };
	checkpoints = new Map();
	recovering = new Map();
	snapshotSeats = new Set();
	ready = new Set();
	recoveryId = 0;
	running = false;
	ended = false;
	constructor(lobby, seats, send) {
		this.send = send;
		this.seats = seats;
		const party = lobby.party
			? {
					format: lobby.party,
					seats,
					wormsPerTeam: lobby.wormsPerTeam,
					names: seats.map((s) => lobby.names?.[s] ?? ''),
				}
			: undefined;
		const { config } = prepareMatch(
			lobby.roster,
			party,
			lobby.clock,
			lobby.seed,
			lobby.terrainMode
		);
		if (!party) config.classicNames = seats.map((s) => lobby.names?.[s] ?? '');
		this.config = { ...config, authoritative: true };
		this.sim = createOnlineGame(this.config);
		this.record('initial');
		this.deadline = performance.now() + 15000;
	}
	get match() {
		return this.sim.game.match;
	}
	hash() {
		return stateHash(this.sim.game, this.sim.world, this.timeline.tick);
	}
	record(id) {
		this.checkpoints.set(id, {
			checkpointId: id,
			logicalTick: this.timeline.tick,
			turnIndex: this.match.turnIndex,
			hash: this.hash(),
		});
	}
	emit(seat, message) {
		this.send(seat, { ...message, matchId: this.config.matchId });
	}
	broadcast(message) {
		for (const seat of this.seats) if (!this.recovering.has(seat)) this.emit(seat, message);
	}
	progress() {
		const tick = this.timeline.tick;
		return { type: 'PROGRESS', hostTick: tick, guestTick: tick, minTick: tick };
	}
	start(now) {
		this.running = true;
		this.startedAt = now;
		this.broadcast({ type: 'MATCH_GO' });
	}
	advance(now) {
		if (this.ended) return;
		if (!this.running) {
			if (now >= this.deadline && this.ready.size) this.start(now);
			return;
		}
		const target = Math.min(
			Math.floor(((now - this.startedAt) * 60) / 1000),
			this.timeline.tick + ONLINE.maxCatchUp
		);
		while (this.timeline.tick < target) {
			const turn = this.match.turnIndex;
			stepOnline(this.sim, this.timeline);
			this.ended = this.match.turnState === 'MATCH_END';
			if (this.ended) this.record('end');
			else if (this.match.turnIndex !== turn) this.record(`turn-${this.match.turnIndex}`);
			if (this.timeline.tick % 3 === 0 || this.ended) this.broadcast(this.progress());
			if (this.ended) break;
		}
	}
	// Recovery is private to this connection. Buffer new commands via history
	// while the client rebuilds its world, then deliver the tail before the clock.
	snapshot() {
		const { game, world } = this.sim;
		const { terrain, ...settings } = world;
		return JSON.stringify({
			game: {
				...game,
				healthFeedback: [...game.healthFeedback],
				explosions: { ...game.explosions, deathEmitted: [...game.explosions.deathEmitted] },
			},
			world: settings,
			terrain: gzipSync(terrain.exportCells(), { level: 1 }).toString('base64'),
			timeline: this.timeline.snapshot(),
		});
	}
	recover(seat) {
		const id = ++this.recoveryId;
		const targetTick = this.timeline.tick;
		const eventCount = this.history.length;
		const state = this.snapshotSeats.has(seat) ? this.snapshot() : undefined;
		const snapshot =
			state && Buffer.byteLength(state) * 2 + 2048 < ONLINE.maxRecoveryBytes ? state : undefined;
		this.recovering.set(seat, { id, targetTick, eventCount, hash: this.hash(), ended: this.ended });
		this.emit(seat, {
			type: 'RECOVERY_BEGIN',
			recoveryId: id,
			targetTick,
			eventCount: snapshot ? 0 : eventCount,
			snapshot,
			serverSequence: eventCount,
			clientSequences: this.sequences,
		});
		for (let offset = 0; !snapshot && offset < eventCount; offset += ONLINE.recoveryChunkEvents)
			this.emit(seat, {
				type: 'RECOVERY_LOG',
				recoveryId: id,
				offset,
				events: this.history.slice(offset, offset + ONLINE.recoveryChunkEvents),
			});
		this.emit(seat, { type: 'RECOVERY_REPLAY', recoveryId: id });
	}
	receive(seat, m) {
		if (m.matchId !== this.config.matchId) return;
		if (m.type === 'RECOVERY_READY') {
			const saved = this.recovering.get(seat);
			if (!saved || saved.id !== m.recoveryId) return;
			if (saved.hash !== m.hash || saved.targetTick !== m.targetTick)
				return this.emit(seat, { type: 'MATCH_STOP', code: 'RECOVERY_FAILED' });
			this.recovering.delete(seat);
			this.ready.add(seat);
			this.emit(seat, {
				type: 'RECOVERY_GO',
				targetTick: saved.targetTick,
				recoveryId: saved.id,
				ended: saved.ended,
			});
			for (const event of this.history.slice(saved.eventCount)) this.emit(seat, event);
			this.emit(seat, this.progress());
			return;
		}
		if (this.recovering.has(seat)) return;
		if (m.type === 'MATCH_FAIL') return this.recover(seat);
		if (m.type === 'CHECKPOINT') {
			const checkpoint = this.checkpoints.get(m.checkpointId);
			if (!checkpoint || checkpoint.hash !== m.hash || checkpoint.logicalTick !== m.logicalTick)
				return this.recover(seat);
			this.emit(seat, { type: 'CHECKPOINT_OK', ...checkpoint });
		}
		if (m.type === 'MATCH_READY') {
			this.ready.add(seat);
			if (this.running) {
				this.emit(seat, { type: 'MATCH_GO' });
				this.emit(seat, this.progress());
			} else if (this.ready.size === this.seats.length) this.start(performance.now());
		}
		if (
			m.type !== 'INPUT_PROPOSE' ||
			!this.running ||
			this.ended ||
			m.turnIndex !== this.match.turnIndex ||
			ownerOf(this.sim) !== seat ||
			m.clientSequence <= (this.sequences[seat] ?? 0)
		)
			return;
		if (this.history.length >= ONLINE.maxHistoryEvents) {
			this.ended = true;
			this.broadcast({ type: 'MATCH_STOP', code: 'INPUT_RATE_LIMIT' });
			return;
		}
		this.sequences[seat] = m.clientSequence;
		this.commit(seat, m.change);
	}
	disconnect(seat) {
		if (
			this.running &&
			!this.ended &&
			ownerOf(this.sim) === seat &&
			this.history.length < ONLINE.maxHistoryEvents
		)
			this.commit(seat, { moveDirection: 0, aimDirection: 0, commands: [] });
	}
	commit(seat, change) {
		const event = {
			type: 'INPUT_COMMIT',
			matchId: this.config.matchId,
			seat,
			serverSequence: this.history.length + 1,
			turnIndex: this.match.turnIndex,
			effectiveTick: this.timeline.tick,
			change,
		};
		this.timeline.enqueue(event);
		this.history.push(event);
		this.broadcast(event);
	}
}
