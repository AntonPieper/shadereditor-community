// authors.md: one line for each author, "- [anna](address)". `anna` is the author's name in our list
// (the first part of every id); the address is where the shaders are, at any git host. A line that an
// issue put there ends in its number, "#12".
import { branchesOf } from './fetch.ts';

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const LINE = /^\s*[-*+]\s+\[([^\]]*)\]\(\s*([^)\s]*)\s*\)(?:\s+#(\d+))?\s*$/;

export interface Author {
	name: string;
	address: string;
	/** The issue that put the line there, and whose closing takes it away. */
	issue?: number;
}

/** What is wrong with a line of authors.md. */
export interface LineProblem {
	line: number;
	why: string;
}

export function describeProblem({ line, why }: LineProblem): string {
	return `authors.md:${line}: ${why}`;
}

/**
 * The lines of authors.md. Everything that is no such list line is text for people and ignored. A line
 * with a problem is not an author, and neither is a second line with a name taken.
 */
export function parseAuthors(text: string): { authors: Author[]; problems: LineProblem[] } {
	const authors: Author[] = [];
	const problems: LineProblem[] = [];
	const taken = new Set<string>();
	for (const [index, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
		const match = LINE.exec(raw);
		if (!match) continue;
		const [, name = '', address = '', issue] = match;
		const why = nameProblem(name, taken) ?? addressProblem(address);
		if (why) {
			problems.push({ line: index + 1, why });
			continue;
		}
		taken.add(name.toLowerCase());
		authors.push({ name, address, ...(issue ? { issue: Number(issue) } : {}) });
	}
	return { authors, problems };
}

function nameProblem(name: string, taken: Set<string>): string | null {
	if (!NAME.test(name)) return `the name "${name}" must be letters, digits and "-", at most 39, not starting or ending with "-"`;
	if (taken.has(name.toLowerCase())) return `the name "${name}" is taken by an earlier line`;
	return null;
}

/** Why `address` cannot be where something of an author's is, or null. */
export function addressProblem(address: string): string | null {
	const url = URL.parse(address);
	if (!url) return `"${address}" is no address`;
	if (url.protocol !== 'https:') return 'the address must be https';
	if (url.username || url.password) return 'the address must not hold a name or a password';
	if (address.length > 400 || /[\u0000-\u0020\u007f-\u009f"<>\\^`{|}]/.test(address)) return 'the address has characters that no address has';
	if (!url.hostname.includes('.')) return 'the address needs a host name';
	return null;
}

/** How a host's browser shows a folder: where the repository ends and branch and folder begin. */
const MARKERS = ['/-/tree/', '/src/branch/', '/tree/'];

interface SplitAddress {
	/** What `git clone` takes. */
	clone: string;
	/** The marker that told the host's form, if the address had one. */
	marker: string | null;
	/** "branch/folder/..." (decoded), or null for the default branch at the root. */
	rest: string | null;
}

interface Problem {
	error: string;
}

/** Split an address into what `git clone` takes and what the browser's address bar adds. */
export function splitAddress(address: string): SplitAddress | Problem {
	const url = new URL(address);
	url.search = '';
	url.hash = '';
	const full = url.pathname;
	for (const marker of MARKERS) {
		const at = full.indexOf(marker);
		if (at <= 0) continue;
		url.pathname = full.slice(0, at);
		let rest: string;
		try {
			rest = withoutSlash(decodeURIComponent(full.slice(at + marker.length)));
		} catch {
			return { error: 'the address is not valid' };
		}
		if (!rest) return { error: 'the address names no branch' };
		return { clone: withoutSlash(url.href), marker, rest };
	}
	return { clone: withoutSlash(url.href), marker: null, rest: null };
}

const withoutSlash = (text: string): string => text.replace(/\/+$/, '');

/** How a host shows a file at a commit, after the repository's address: by the marker of its folder addresses, else by its name. */
const FILE_AT_COMMIT: Record<string, string> = { '/tree/': '/blob/', '/-/tree/': '/-/blob/', '/src/branch/': '/src/commit/' };
const HOST_MARKER: Record<string, string> = { 'github.com': '/tree/', 'gitlab.com': '/-/tree/', 'codeberg.org': '/src/branch/' };

/**
 * The address of `file` (from the top of the repository) at `commit`, in the form of the author's host;
 * null for a host whose form the build does not know.
 */
export function codeAddress(address: string, commit: string, file: string): string | null {
	const split = splitAddress(address);
	if ('error' in split) return null;
	const marker = split.marker ?? HOST_MARKER[new URL(split.clone).hostname.toLowerCase()];
	const form = marker && FILE_AT_COMMIT[marker];
	if (!form) return null;
	const repository = split.clone.replace(/\.git$/, '');
	return `${repository}${form}${commit}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

/** Where an author's shaders are. */
export interface Place {
	clone: string;
	/** null for the default one. */
	branch: string | null;
	/** "" for the root. */
	folder: string;
}

/** Says which branches the repository at an address has. */
export type BranchList = (clone: string) => string[];

/** Resolve an address. A branch name may hold slashes, so the repository is asked which branches it has. */
export function resolveAddress(address: string, branches: BranchList = branchesOf): Place | Problem {
	const split = splitAddress(address);
	if ('error' in split) return split;
	const { clone, rest } = split;
	if (rest === null) return { clone, branch: null, folder: '' };
	let names: string[];
	try {
		names = branches(clone);
	} catch {
		return { error: 'the repository cannot be reached to read its branches' };
	}
	const [branch] = names.filter(name => rest === name || rest.startsWith(`${name}/`)).sort((a, b) => b.length - a.length);
	if (!branch) return { error: `no branch of the repository starts the path "${rest}"` };
	const folders = rest.slice(branch.length + 1).split('/').filter(Boolean);
	if (folders.some(name => name === '.' || name === '..' || name.toLowerCase() === '.git')) return { error: 'the folder is not a folder inside the repository' };
	return { clone, branch, folder: folders.join('/') };
}
