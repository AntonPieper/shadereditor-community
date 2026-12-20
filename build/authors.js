'use strict';
// authors.md: one line for each author, "- [anna](address)". `anna` is the author's name in our list
// (the first part of every id); the address is where the shaders are, at any git host.
const { execFileSync } = require('child_process');
const { gitEnv } = require('./fetch');

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const LINE = /^\s*[-*+]\s+\[([^\]]*)\]\(\s*([^)\s]*)\s*\)\s*$/;

/**
 * The lines of authors.md. Everything that is no such list line is text for people and ignored.
 * Returns { authors: [{ name, address, line }], problems: ["authors.md:3: ..."] }; a line with a
 * problem is not an author, and neither is a second line with a name taken.
 */
function parseAuthors(text) {
	const authors = [], problems = [], seen = new Set();
	text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
		const m = LINE.exec(raw);
		if (!m) return;
		const at = `authors.md:${i + 1}`;
		const [, name, address] = m;
		if (!NAME.test(name)) return problems.push(`${at}: the name "${name}" must be letters, digits and "-", at most 39, not starting or ending with "-"`);
		if (seen.has(name.toLowerCase())) return problems.push(`${at}: the name "${name}" is taken by an earlier line`);
		const bad = addressProblem(address);
		if (bad) return problems.push(`${at}: ${bad}`);
		seen.add(name.toLowerCase());
		authors.push({ name, address, line: i + 1 });
	});
	return { authors, problems };
}

function addressProblem(address) {
	let u;
	try { u = new URL(address); } catch (e) { return `"${address}" is no address`; }
	if (u.protocol !== 'https:') return 'the address must be https';
	if (u.username || u.password) return 'the address must not hold a name or a password';
	if (address.length > 400 || /[\u0000-\u0020\u007f-\u009f"<>\\^`{|}]/.test(address)) return 'the address has characters that no address has';
	if (!u.hostname.includes('.')) return 'the address needs a host name';
	return null;
}

// How a host's browser shows a folder: where the repository ends and branch and folder begin.
const MARKERS = ['/-/tree/', '/src/branch/', '/tree/'];

/**
 * Split an address into what `git clone` takes and what the browser's address bar adds.
 * Returns { clone, rest } where rest is "branch/folder/..." (decoded) or null for the default
 * branch at the root.
 */
function splitAddress(address) {
	const u = new URL(address);
	u.search = ''; u.hash = '';
	const path = u.pathname;
	for (const marker of MARKERS) {
		const at = path.indexOf(marker);
		if (at > 0) {
			u.pathname = path.slice(0, at);
			let rest;
			try { rest = decodeURIComponent(path.slice(at + marker.length)).replace(/\/+$/, ''); } catch (e) { return { error: 'the address is not valid' }; }
			if (!rest) return { error: 'the address names no branch' };
			return { clone: u.href.replace(/\/+$/, ''), rest };
		}
	}
	return { clone: u.href.replace(/\/+$/, ''), rest: null };
}

/** The branches of a repository, from the repository itself (a branch name may hold slashes). */
function branchesOf(clone, run = execFileSync) {
	const out = run('git', ['ls-remote', '--heads', '--quiet', clone], { env: gitEnv(), encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
	return out.split('\n').map(l => l.split('\t')[1]).filter(Boolean).map(r => r.replace(/^refs\/heads\//, ''));
}

/**
 * Resolve an address: { clone, branch, folder } with the branch null for the default one and the
 * folder "" for the root; or { error }. `branches` lists the repository's branches (given by the
 * caller, so that a test needs no network).
 */
function resolveAddress(address, branches = branchesOf) {
	const s = splitAddress(address);
	if (s.error) return s;
	if (s.rest === null) return { clone: s.clone, branch: null, folder: '' };
	let list;
	try { list = branches(s.clone); } catch (e) { return { error: 'the repository cannot be reached to read its branches' }; }
	const branch = list.filter(b => s.rest === b || s.rest.startsWith(b + '/')).sort((a, b) => b.length - a.length)[0];
	if (!branch) return { error: `no branch of the repository starts the path "${s.rest}"` };
	const folder = s.rest.slice(branch.length + 1);
	const parts = folder.split('/').filter(Boolean);
	if (parts.some(p => p === '.' || p === '..' || p.toLowerCase() === '.git')) return { error: 'the folder is not a folder inside the repository' };
	return { clone: s.clone, branch, folder: parts.join('/') };
}

module.exports = { parseAuthors, addressProblem, splitAddress, resolveAddress, branchesOf };
