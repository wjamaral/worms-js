import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import './build.mjs';

await build({
	absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
	stdin: {
		contents:
			"export {LobbyClient,inviteUrl} from '../src/shared/realtime/client';export {OnlineMatch} from '../src/shared/realtime/onlineMatch'",
		resolveDir: fileURLToPath(new URL('..', import.meta.url)),
	},
	outfile: 'dist/test-client.mjs',
	bundle: true,
	platform: 'node',
	format: 'esm',
});
const remote = process.argv[2];
const server = remote
	? null
	: spawn(process.execPath, [fileURLToPath(new URL('../dist/server.mjs', import.meta.url))], {
			env: { ...process.env, PORT: '0', LISTEN_HOST: '127.0.0.1' },
			stdio: ['ignore', 'pipe', 'inherit'],
		});
const clients = [],
	matches = [];
try {
	const base =
		remote ??
		'http://127.0.0.1:' +
			String((await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) }))[0])
				.trim()
				.split(' ')
				.at(-1);
	process.env.NEXT_PUBLIC_RENDER_URL = base;
	const { LobbyClient, inviteUrl, OnlineMatch } = await import('../dist/test-client.mjs');
	assert.equal((await fetch(`${base}/health`)).status, 200);
	assert.equal(
		(await fetch(`${base}/rooms?party=freeForAll&wormsPerTeam=5`, { method: 'POST' })).status,
		400
	);
	assert.equal(
		(
			await fetch(`${base}/rooms`, {
				method: 'POST',
				headers: { Origin: 'https://invalid.example' },
			})
		).status,
		403
	);
	let commits = 0,
		restored = false;
	const snapshots = new Set();
	const recovered = new Set();
	async function until(check, ms = 10000) {
		const end = Date.now() + ms;
		while (!check()) {
			for (const client of clients) assert.ok(!client.snapshot.error, client.snapshot.error);
			for (const match of matches) if (match) assert.ok(!match.error, match.error);
			if (Date.now() > end) throw Error(`Timeout: ${check}`);
			await sleep(15);
		}
	}
	for (let i = 0; i < 8; i++) {
		const client = new LobbyClient();
		client.provider = 'render';
		clients.push(client);
		client.onMessage((m) => {
			if (m.type === 'MATCH_PREPARE' && !matches[i]) {
				assert.equal(m.config.authoritative, true);
				const match = new OnlineMatch(client, m.config, client.snapshot.credential.seat);
				matches[i] = match;
				match.ready();
			}
			if (i === 0 && m.type === 'INPUT_COMMIT') commits++;
			if (i === 7 && m.type === 'RECOVERY_GO') restored = true;
			if (m.type === 'RECOVERY_BEGIN' && m.snapshot) snapshots.add(i);
			if (m.type === 'RECOVERY_GO') recovered.add(i);
		});
		if (!i)
			await client.createRoom(
				3,
				'freeForAll',
				{ matchSeconds: 60, turnSeconds: 10 },
				7,
				'pangea',
				2
			);
		else await client.joinRoom(clients[0].snapshot.credential.roomId);
		await until(() => client.snapshot.status === 'connected');
		client.send({ type: 'SET_PLAYER_NAME', name: `Player ${i}` });
	}
	const id = clients[0].snapshot.credential.roomId;
	assert.ok(inviteUrl('https://example.com/', id, 'render').endsWith(`?room=${id}&server=render`));
	await until(() => clients[0].snapshot.room?.players?.length === 8);
	clients[0].send({ type: 'START' });
	await until(() => matches.filter((m) => m.started).length === 8);
	assert.equal(matches[0].simulation.game.worms.length, 16);
	const start = performance.now();
	// A divergent browser must be corrected at the next checkpoint.
	matches[5].simulation.game.worms[0].name = 'different-local-state';
	let moved = false,
		stopped = false,
		offline = false,
		rejoined = false;
	while (performance.now() - start < 38000) {
		for (const [index, match] of matches.entries()) {
			if (index === 7 && offline && !rejoined) continue;
			if (index === 6 && matches[0].timeline.tick > 110 && matches[0].timeline.tick < 360) continue;
			assert.ok(!match.error, match.error);
			match.advance(1 / 60);
		}
		const tick = matches[0].timeline.tick;
		if (tick > 180 && !offline) {
			clients[7].disconnect();
			offline = true;
		}
		if (tick > 220 && !moved) {
			matches[0].propose({ moveDirection: 1, commands: [] });
			moved = true;
		}
		if (tick > 240 && !stopped) {
			matches[0].propose({ moveDirection: 0, commands: [] });
			stopped = true;
		}
		if (tick > 300 && !rejoined) {
			clients[7].reconnect();
			rejoined = true;
		}
		if (
			matches.every(
				(m) => !m.status && m.simulation.game.match.turnIndex >= 2 && m.checkpointStatus === 'OK'
			)
		)
			break;
		await sleep(16);
	}
	assert.ok(restored);
	assert.ok(commits >= 2);
	assert.ok(
		matches.every((m) => m.simulation.game.match.turnIndex === 2 && m.checkpointStatus === 'OK')
	);
	for (const index of [5, 6, 7]) {
		assert.ok(recovered.has(index), `Missing recovery for client ${index}`);
		assert.ok(snapshots.has(index), `Missing server snapshot for client ${index}`);
	}
	assert.equal(matches[5].simulation.game.worms[0].name, matches[0].simulation.game.worms[0].name);
	// Compare at a common tick after the repaired player catches up.
	assert.equal(new Set(matches.map((m) => m.checkpointHash)).size, 1);
	console.log(
		'8 clients, 16 worms, input, reconnect, turn change and identical checkpoint hashes OK'
	);
} finally {
	for (const match of matches) match?.dispose();
	for (const client of clients) client.leave();
	server?.kill();
}
