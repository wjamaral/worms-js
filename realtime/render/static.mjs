import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../out/', import.meta.url));
const types = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.woff2': 'font/woff2',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.json': 'application/json',
	'.txt': 'text/plain',
	'.svg': 'image/svg+xml',
	'.ico': 'image/x-icon',
};
const assets = new Map();
if (existsSync(root)) {
	for (const name of readdirSync(root, { recursive: true })) {
		if (!Object.hasOwn(types, extname(name))) continue;
		assets.set(`/${name.replaceAll('\\', '/')}`, join(root, name));
	}
}
export function serveGame(path, req, res) {
	const file = assets.get(path === '/' ? '/index.html' : path);
	if (!file) return false;
	res.writeHead(200, {
		'Content-Type': types[extname(file)],
		'Cache-Control': path.startsWith('/_next/static/')
			? 'public,max-age=31536000,immutable'
			: 'no-cache',
	});
	if (req.method === 'HEAD') res.end();
	else
		createReadStream(file)
			.on('error', () => res.destroy())
			.pipe(res);
	return true;
}
