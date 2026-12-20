'use strict';
// Fetching an author's repository: a shallow clone, without hooks, templates, submodules or LFS,
// by `git` alone. No code of an author runs; the files are only read afterwards.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * The environment of every git call: no user or system configuration (so no credential helper, no
 * LFS filter, no hook path), no questions, https only. What git itself reads to be pointed
 * elsewhere (GIT_CONFIG_COUNT/KEY_n/VALUE_n, GIT_ALLOW_PROTOCOL) is passed through: the tests use
 * git's own `url.<base>.insteadOf` to stand in for a host, so that the whole build runs on local
 * repositories.
 */
function gitEnv() {
	const env = {
		PATH: process.env.PATH, HOME: os.tmpdir(), GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'true',
		GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_ALLOW_PROTOCOL: 'https', LC_ALL: 'C',
	};
	for (const k of Object.keys(process.env)) if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(k) || k === 'GIT_ALLOW_PROTOCOL') env[k] = process.env[k];
	return env;
}

const git = (args, opts = {}) => execFileSync('git', args, { env: gitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

/** The commit a branch (the default one when null) is at, asked of the repository without cloning it. */
function remoteHead(clone, branch, timeout = 60000) {
	const out = git(['ls-remote', '--quiet', clone, branch ? `refs/heads/${branch}` : 'HEAD'], { timeout });
	const sha = out.split('\n').map(l => l.split('\t')).find(([s, r]) => /^[0-9a-f]{40}$/.test(s) && r);
	if (!sha) throw new Error('the repository has no such branch');
	return sha[0];
}

/**
 * Clone `clone` (branch or the default one) at depth 1 into `dest`, which must not exist.
 * Returns { commit, date } with the date of the commit as YYYY-MM-DD in UTC. The .git folder stays,
 * for renames(); remove it with dropGit() as soon as that is done. Throws with git's message.
 */
function fetchRepository(clone, branch, dest, timeout = 300000) {
	fs.mkdirSync(path.dirname(dest), { recursive: true });
	const args = ['-c', 'core.hooksPath=' + os.devNull, '-c', 'core.fsmonitor=false', '-c', 'core.autocrlf=false',
		'-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--single-branch', '--no-tags',
		'--no-recurse-submodules', '--template=', '--config', 'core.hooksPath=' + os.devNull];
	if (branch) args.push('--branch', branch);
	args.push('--', clone, dest);
	try { git(args, { timeout }); } catch (e) { throw new Error(String(e.stderr || e.message).trim().split('\n').pop()); }
	const commit = git(['-C', dest, 'rev-parse', 'HEAD']).trim();
	const seconds = Number(git(['-C', dest, 'log', '-1', '--format=%ct']).trim());
	return { commit, date: new Date(seconds * 1000).toISOString().slice(0, 10) };
}

const dropGit = dest => fs.rmSync(path.join(dest, '.git'), { recursive: true, force: true });

/**
 * Which files of `old` (a commit that was built before) are which files of the commit in `dest`, by
 * git's own rename detection (`git diff -M`): a Map old path -> new path of the files that were moved
 * or renamed. Empty when the old commit cannot be fetched (it may be gone).
 */
function renames(dest, old, timeout = 120000) {
	try {
		git(['-C', dest, 'fetch', '--quiet', '--depth', '1', '--no-tags', '--no-recurse-submodules', 'origin', old], { timeout });
		const out = git(['-C', dest, 'diff', '-M', '--name-status', '-z', old, 'HEAD'], { timeout, maxBuffer: 1 << 28 }).split('\0');
		const map = new Map();
		for (let i = 0; i < out.length; i++) if (/^R\d*$/.test(out[i])) { map.set(out[i + 1], out[i + 2]); i += 2; } else if (out[i]) i += /^[CR]/.test(out[i]) ? 2 : 1;
		return map;
	} catch (e) { return new Map(); }
}

module.exports = { fetchRepository, remoteHead, dropGit, renames, gitEnv };
