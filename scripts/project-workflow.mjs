import { spawnSync } from 'node:child_process';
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
			throw new Error('Available actions: notes, commit, merge-main, push.');
	}
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
