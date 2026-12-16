import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

await build({
	absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
	entryPoints: ['render/server.mjs'],
	outfile: 'dist/server.mjs',
	platform: 'node',
	format: 'esm',
	target: 'node24',
	bundle: true,
	external: ['ws'],
});
