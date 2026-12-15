import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));

function git(args, capture = false) {
	const result = spawnSync('git', args, {
		cwd,
		encoding: 'utf8',
		stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(`git ${args[0]} failed (${result.signal ?? result.status}).`);
	}
	return result.stdout?.trim();
}

function resolveCommit(ref) {
	return git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], true);
}

function releaseNotes(base, target = 'HEAD') {
	const end = resolveCommit(target);
	const previousTag =
		base ??
		git(['tag', '--merged', end, '--sort=-version:refname', 'v*'], true).split('\n').find(Boolean);
	const start = previousTag && resolveCommit(previousTag);
	if (start) git(['merge-base', '--is-ancestor', start, end]);
	const changes = git(
		['log', '--no-merges', '--format=- %s (%h)', start ? `${start}..${end}` : end, '--'],
		true
	);
	console.log(
		`## ${target === 'HEAD' ? 'Unreleased' : target}\n\n${changes || '_No commits in this range._'}`
	);
}

function releaseMetadata(version, notes = []) {
	const read = (file) => readFileSync(join(cwd, file), 'utf8');
	const pkg = JSON.parse(read('package.json'));
	const lock = JSON.parse(read('package-lock.json'));
	const readme = read('README.md');
	const section = /^## Release notes\r?\n\s*### v([\d.]+)\r?\n([\s\S]*?)(?=^##|(?![\s\S]))/m.exec(
		readme
	);
	if (
		!section ||
		!/^- \S/m.test(section[2]) ||
		section[1] !== pkg.version ||
		lock.version !== pkg.version ||
		lock.packages[''].version !== pkg.version
	) {
		throw new Error('The latest README notes, package version and lockfile must agree.');
	}
	if (version === undefined) {
		if (
			git(['status', '--porcelain'], true) ||
			resolveCommit('HEAD') !== resolveCommit(`refs/tags/v${pkg.version}`)
		) {
			throw new Error(
				'Deploy a clean, tagged release. Run release:prepare before publishing new changes.'
			);
		}
		console.log(`Verified v${pkg.version}`);
		return;
	}
	const valid = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
	const current = pkg.version.split('.').map(Number);
	const change = version
		.split('.')
		.map((part, i) => Number(part) - current[i])
		.find(Boolean);
	if (
		!valid.test(version) ||
		!(change > 0) ||
		!notes.length ||
		notes.some((note) => !note.trim() || /[\r\n]/.test(note))
	) {
		throw new Error('Usage: release:prepare -- <new x.y.z> "Change one" "Change two"');
	}
	const newline = readme.includes('\r\n') ? '\r\n' : '\n';
	const bullets = notes.map((note) => `- ${note.trim()}`).join(newline);
	const entry = [`### v${version}`, '', bullets, '', ''].join(newline);
	const offset = section.index + section[0].indexOf('### v');
	pkg.version = lock.version = lock.packages[''].version = version;
	writeFileSync(join(cwd, 'package.json'), `${JSON.stringify(pkg, null, '\t')}\n`);
	writeFileSync(join(cwd, 'package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
	writeFileSync(join(cwd, 'README.md'), readme.slice(0, offset) + entry + readme.slice(offset));
}

function mergeMain(branch) {
	if (branch === 'main') throw new Error('Specify the source branch to merge into main.');
	const source = `refs/heads/${branch}`;
	resolveCommit(source);
	if (git(['status', '--porcelain'], true)) {
		throw new Error('Commit or set aside working tree changes before merging.');
	}
	git(['switch', 'main']);
	git(['merge', '--no-edit', '--', source]);
}

const [action, ...args] = process.argv.slice(2);
try {
	switch (action) {
		case 'prepare':
			releaseMetadata(args[0] ?? '', args.slice(1));
			break;
		case 'check':
			releaseMetadata();
			break;
		case 'notes':
			if (args.length > 2) throw new Error('Usage: notes [base-ref] [target-ref]');
			releaseNotes(...args);
			break;
		case 'commit':
			if (args.length !== 1 || !args[0].trim()) throw new Error('Usage: commit "message"');
			git(['symbolic-ref', '--quiet', 'HEAD'], true);
			git(['commit', '-m', args[0]]);
			break;
		case 'merge-main':
			if (args.length !== 1) throw new Error('Usage: merge-main <local-branch>');
			mergeMain(args[0]);
			break;
		case 'push': {
			if (args.length > 1) throw new Error('Usage: push [remote]');
			const branch = git(['symbolic-ref', 'HEAD'], true);
			const remote = args[0] ?? 'fork';
			git(['remote', 'get-url', '--push', '--', remote], true);
			git(['push', '--', remote, `${branch}:${branch}`]);
			break;
		}
		default:
			throw new Error('Available actions: prepare, check, notes, commit, merge-main, push.');
	}
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
