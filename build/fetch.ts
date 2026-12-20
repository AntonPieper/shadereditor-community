// Fetching an author's repository: a shallow clone, without hooks, templates, submodules or LFS,
// by `git` alone. No code of an author runs; the files are only read afterwards.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { messageOf } from './text.ts';

const MINUTE = 60_000;

/**
 * The environment of every git call: no user or system configuration (so no credential helper, no
 * LFS filter, no hook path), no questions, https only. What git itself reads to be pointed
 * elsewhere (GIT_CONFIG_COUNT/KEY_n/VALUE_n, GIT_ALLOW_PROTOCOL) is passed through: the tests use
 * git's own `url.<base>.insteadOf` to stand in for a host, so that the whole build runs on local
 * repositories.
 */
function gitEnvironment(): NodeJS.ProcessEnv {
	const environment: NodeJS.ProcessEnv = {
		PATH: process.env.PATH,
		HOME: os.tmpdir(),
		GIT_TERMINAL_PROMPT: '0',
		GIT_ASKPASS: 'true',
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_CONFIG_GLOBAL: os.devNull,
		GIT_ALLOW_PROTOCOL: 'https',
		LC_ALL: 'C',
	};
	for (const [key, value] of Object.entries(process.env)) {
		if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(key) || key === 'GIT_ALLOW_PROTOCOL') environment[key] = value;
	}
	return environment;
}

function git(args: string[], timeout: number): string {
	return execFileSync('git', args, {
		env: gitEnvironment(),
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		maxBuffer: 1 << 28,
		timeout,
	});
}

/** The last line git wrote about a call that failed. */
function complaint(thrown: unknown): string {
	const said = thrown instanceof Error && 'stderr' in thrown ? String(thrown.stderr) : '';
	return (said || messageOf(thrown)).trim().split('\n').pop() ?? '';
}

/** The branches of a repository, from the repository itself. */
export function branchesOf(clone: string): string[] {
	const branches: string[] = [];
	for (const line of git(['ls-remote', '--heads', '--quiet', clone], MINUTE).split('\n')) {
		const ref = line.split('\t')[1];
		if (ref) branches.push(ref.replace(/^refs\/heads\//, ''));
	}
	return branches;
}

/** The commit a branch (the default one when null) is at, asked of the repository without cloning it. */
export function remoteHead(clone: string, branch: string | null): string {
	const answer = git(['ls-remote', '--quiet', clone, branch ? `refs/heads/${branch}` : 'HEAD'], MINUTE);
	for (const line of answer.split('\n')) {
		const [commit = '', ref] = line.split('\t');
		if (/^[0-9a-f]{40}$/.test(commit) && ref) return commit;
	}
	throw new Error('the repository has no such branch');
}

/**
 * Clone `clone` at a branch (the default one when null) and depth 1 into `dest`, which must not exist, and
 * return its commit. The .git folder stays, for renames(); remove it with dropGit() as soon as that is done.
 * Throws with git's message.
 */
export function fetchRepository(clone: string, branch: string | null, dest: string): string {
	fs.mkdirSync(path.dirname(dest), { recursive: true });
	const noHooks = `core.hooksPath=${os.devNull}`;
	const args = ['-c', noHooks, '-c', 'core.fsmonitor=false', '-c', 'core.autocrlf=false', '-c', 'advice.detachedHead=false'];
	args.push('clone', '--quiet', '--depth', '1', '--single-branch', '--no-tags', '--no-recurse-submodules', '--template=', '--config', noHooks);
	if (branch) args.push('--branch', branch);
	args.push('--', clone, dest);
	try {
		git(args, 5 * MINUTE);
	} catch (thrown) {
		throw new Error(complaint(thrown));
	}
	return git(['-C', dest, 'rev-parse', 'HEAD'], MINUTE).trim();
}

/** Put some folders of a repository at one commit into `dest`, an empty folder. Throws with git's message. */
export function fetchFolders(clone: string, commit: string, folders: string[], dest: string): void {
	const inDest = (...args: string[]): string => git(['-C', dest, '-c', `core.hooksPath=${os.devNull}`, '-c', 'core.autocrlf=false', ...args], 5 * MINUTE);
	try {
		inDest('init', '--quiet', '--template=');
		inDest('remote', 'add', 'origin', clone);
		inDest('fetch', '--quiet', '--depth', '1', '--no-tags', '--no-recurse-submodules', '--filter=blob:none', 'origin', commit);
		// Only so are the files fetched together; a checkout of paths asks for one after the other.
		inDest('sparse-checkout', 'set', ...folders);
		inDest('checkout', '--quiet', commit);
	} catch (thrown) {
		throw new Error(complaint(thrown));
	}
	dropGit(dest);
}

export function dropGit(dest: string): void {
	fs.rmSync(path.join(dest, '.git'), { recursive: true, force: true });
}

/**
 * Which files of `old` (a commit that was built before) are which files of the commit in `dest`, by
 * git's own rename detection (`git diff -M`): old path to new path of the files that were moved or
 * renamed. Empty when the old commit cannot be fetched (it may be gone).
 */
export function renames(dest: string, old: string): Map<string, string> {
	try {
		git(['-C', dest, 'fetch', '--quiet', '--depth', '1', '--no-tags', '--no-recurse-submodules', 'origin', old], 2 * MINUTE);
		return renamesIn(git(['-C', dest, 'diff', '-M', '--name-status', '-z', old, 'HEAD'], 2 * MINUTE));
	} catch {
		return new Map();
	}
}

/** `git diff --name-status -z`: a status, then one path, or two after R (renamed) and C (copied). */
function renamesIn(diff: string): Map<string, string> {
	const moved = new Map<string, string>();
	const fields = diff.split('\0').values();
	for (const status of fields) {
		const from = fields.next().value;
		if (!/^[RC]/.test(status)) continue;
		const to = fields.next().value;
		if (status.startsWith('R') && from !== undefined && to !== undefined) moved.set(from, to);
	}
	return moved;
}
