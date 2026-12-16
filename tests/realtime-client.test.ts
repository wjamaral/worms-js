import { expect, it } from 'vitest';
import {
	inviteProvider,
	inviteUrl,
	LobbyClient,
	parseServerMessage,
} from '../src/shared/realtime/client';

it('defaults new rooms to Render and strips unrelated invite parameters', () => {
	expect(new LobbyClient().provider).toBe('render');
	expect(inviteUrl('https://ragna13377.github.io/worms-js/?token=secret#x', 'A7F2KD')).toBe(
		'https://ragna13377.github.io/worms-js/?room=A7F2KD&server=render'
	);
	expect(inviteProvider(new URLSearchParams('room=A7F2KD'))).toBe('cloudflare');
});
it.each(['cloudflare', 'render'] as const)('keeps the %s server in invitations', (provider) => {
	const url = new URL(
		inviteUrl('https://worms-js-multiplayer.onrender.com/?server=render', 'A7F2KD', provider)
	);
	expect(url.searchParams.get('server')).toBe(provider);
	expect(inviteProvider(url.searchParams)).toBe(provider);
});
it('validates server messages at the client boundary', () => {
	expect(parseServerMessage('{"type":"CONNECTED","seat":"HOST"}')).toEqual({
		type: 'CONNECTED',
		seat: 'HOST',
	});
	for (const raw of [
		'{',
		'null',
		'{"type":"CONNECTED","seat":"THIRD"}',
		'{"type":"ROOM_STATE","state":{}}',
		'{"type":"PHYSICS"}',
	])
		expect(parseServerMessage(raw)).toBeNull();
});
