// Joining the list by an issue. The issue is the request: a line of authors.md that ends in its number is what it
// asked for. Its one comment of the bot says how things stand, and carries the moment of the last request it answers,
// so that any run finds what is still waiting, whichever event started it. In the issue itself only the box is emptied.
import { addressProblem, parseAuthors, splitAddress, resolveAddress, type Author, type BranchList } from './authors.ts';
import { CHECKS } from './checks.ts';
import type { Own } from './comment.ts';
import { remoteHead } from './fetch.ts';
import { firstLine, messageOf } from './text.ts';
import type { Versions } from './versions.ts';

interface Account {
	__typename: string;
	login: string;
}

/** An issue as issues.graphql gives it. */
export interface Issue {
	number: number;
	title: string;
	body: string;
	state: 'OPEN' | 'CLOSED';
	createdAt: string;
	closedAt: string | null;
	/** null for a deleted account. */
	author: { login: string } | null;
	userContentEdits: { nodes: { editedAt: string; editor: Account | null }[] };
	timelineItems: { nodes: { createdAt?: string }[] };
}

/** What one waiting issue asks, and what was found out without its repository's files. */
export interface Request {
	number: number;
	/** The moment of the request: the comment carries it. */
	stamp: string;
	/** Why it cannot be done; and whether the issue has shaders in the list, which stay. */
	refused?: string;
	isListed?: boolean;
	/** The line's newest commit is the one its comment is about. */
	isUnchanged?: boolean;
	/** The line of authors.md that is checked. */
	line?: Author;
	/** The line it replaces or adds to, and the issue's other lines, which it takes away: brought back when the new one gives no shader. */
	before?: Author;
	dropped?: Author[];
	/** The names of the lines a closed issue took away. */
	closed?: string[];
}

/** The words of the box, which also tell a sign-up issue from any other. */
export const BOX = 'Tap this box';
const BOX_TICKED = /^- \[[xX]\](?= Changed something\? Tap this box\.)/gm;

const hasWords = ({ title, body }: Issue): boolean => /^Add [^\s/]+\/[^\s/]+$/.test(title.trim()) || body.includes(BOX);

/** The last thing somebody did with it: opened, edited, closed or reopened. The bot's own edit, which empties the box, asks for nothing. */
function stampOf({ state, createdAt, userContentEdits, closedAt, timelineItems }: Issue): string {
	const edits = userContentEdits.nodes.filter(({ editor }) => !(editor?.__typename === 'Bot' && editor.login === 'github-actions'));
	const moved = state === 'CLOSED' ? closedAt : timelineItems.nodes.at(-1)?.createdAt;
	return [createdAt, ...edits.map(edit => edit.editedAt), moved].filter(at => typeof at === 'string').sort().at(-1) as string;
}

/** The issue's text with its box emptied; null when nothing is to be written: no such ticked line, or somebody asked again after `stamp`. */
export function emptied(issue: Issue, stamp: string): string | null {
	if (stampOf(issue) > stamp || issue.body.match(BOX_TICKED)?.length !== 1) return null;
	return issue.body.replace(BOX_TICKED, '- [ ]');
}

const formatLine = ({ name, address, issue }: Author): string => `- [${name}](${address})${issue ? ` #${issue}` : ''}`;

/** The text with the line of `name` replaced, added or (without `line`) taken away. */
export function setLine(text: string, name: string, line: Author | null): string {
	const lines = text.replace(/\n+$/, '').split('\n');
	const at = lines.findIndex(raw => parseAuthors(raw).authors[0]?.name.toLowerCase() === name.toLowerCase());
	if (at >= 0) lines.splice(at, 1, ...line ? [formatLine(line)] : []);
	else if (line) lines.push(formatLine(line));
	return `${lines.join('\n')}\n`;
}

const repositoryOf = (address: string): string => {
	const split = splitAddress(address);
	return 'error' in split ? address : split.clone.toLowerCase().replace(/\.git$/, '');
};

/** The address in an issue's text, which must be one of a repository of `login` at GitHub; or why it is not. */
export function addressIn(body: string, login: string): { address: string } | { problem: string } {
	const found = /^[ \t]*<?(https:\/\/[^\s<>]+?)>?[ \t]*\r?$/m.exec(body)?.[1];
	if (!found) return { problem: 'This issue has no https address of a repository on a line of its own.' };
	const problem = addressProblem(found);
	if (problem) return { problem: `This address cannot be used: ${problem}.` };
	const url = new URL(found);
	const [owner = '', repository = ''] = url.pathname.slice(1).split('/');
	if (url.hostname !== 'github.com' || url.port || !repository) return { problem: 'Only a repository at github.com joins by an issue. For another host, open a pull request that adds a line to authors.md.' };
	if (owner.toLowerCase() !== login.toLowerCase()) {
		return { problem: `The repository is not yours: only its owner adds it. For an organization's repository, open a pull request that adds a line to authors.md.` };
	}
	return { address: found.replace(/\/+$/, '') };
}

export interface Plan {
	/** authors.md as it is to be checked. */
	authors: string;
	requests: Request[];
	/** Whether anything is to be built and published. */
	build: boolean;
}

/** The ids of an author's shaders on record that are not hidden. */
export const idsOf = (name: string, { shaders }: Versions, hidden: ReadonlySet<string>): string[] => Object.keys(shaders).filter(id => shaders[id]?.author === name && !hidden.has(id));

/** What the waiting issues ask, oldest request first. Asks the hosts for branches and commits, and reads no repository. */
export function plan(issues: Issue[], own: Map<number, Own>, authorsText: string, versions: Versions, branches?: BranchList, hidden: ReadonlySet<string> = new Set()): Plan {
	// Only the comment knows what was refused. Where it does not say what the list has, the author counts as not built, and the next build says it.
	for (const { name, issue } of parseAuthors(authorsText).authors) {
		const record = versions.authors[name];
		const said = issue && own.get(issue);
		if (record && issue && !(said && said.commit === record.commit && said.count === idsOf(name, versions, hidden).length)) record.commit = null;
	}
	let authors = authorsText;
	const requests: Request[] = [];
	const listedNumbers = new Set(parseAuthors(authorsText).authors.map(line => line.issue));
	// An issue with a line is a sign-up whatever its words are now.
	const waiting = issues.filter(issue => (listedNumbers.has(issue.number) || hasWords(issue)) && stampOf(issue) > (own.get(issue.number)?.stamp ?? ''));
	for (const issue of waiting.sort((a, b) => stampOf(a).localeCompare(stampOf(b)) || a.number - b.number)) {
		const request: Request = { number: issue.number, stamp: stampOf(issue) };
		const listed = parseAuthors(authors).authors;
		const lines = listed.filter(line => line.issue === issue.number);
		if (issue.state === 'CLOSED') {
			// Without a line there is something to say only where the comment still names a list: the run that took it off broke.
			if (!lines.length && !own.get(issue.number)?.commit) continue;
			for (const { name } of lines) authors = setLine(authors, name, null);
			requests.push({ ...request, closed: lines.map(line => line.name) });
			continue;
		}
		const login = issue.author?.login ?? '';
		const given = addressIn(issue.body, login);
		const refuse = (why: string): void => { requests.push({ ...request, refused: why, isListed: lines.length > 0 }); };
		if ('problem' in given) {
			refuse(given.problem);
			continue;
		}
		const repository = repositoryOf(given.address);
		const named = listed.find(line => line.name.toLowerCase() === login.toLowerCase());
		const before = listed.find(line => repositoryOf(line.address) === repository) ?? lines[0];
		if (!before && named) {
			refuse(repositoryOf(named.address).startsWith(`https://github.com/${login.toLowerCase()}/`)
				? `The list has one repository for each account, and yours is ${named.address}.`
				: 'The name of your account is taken in the list. Open a pull request that adds a line to authors.md.');
			continue;
		}
		const line: Author = { name: before?.name ?? login, address: given.address, issue: issue.number };
		if (!parseAuthors(formatLine(line)).authors.length) {
			refuse('This account name cannot be used in the list. Open a pull request that adds a line to authors.md.');
			continue;
		}
		let head: string;
		try {
			const place = resolveAddress(given.address, branches);
			if ('error' in place) throw new Error(place.error);
			head = remoteHead(place.clone, place.branch);
		} catch (thrown) {
			const why = firstLine(messageOf(thrown));
			refuse(/branch/.test(why) ? `${why[0]?.toUpperCase()}${why.slice(1)}.` : 'The repository cannot be reached. Is it public?');
			continue;
		}
		const record = versions.authors[line.name];
		if (before?.issue === issue.number && before.address === line.address && record?.commit === head && record.checks === CHECKS) {
			requests.push({ ...request, line, isUnchanged: true });
			continue;
		}
		// One issue, one line.
		const dropped = lines.filter(other => other.name !== line.name);
		for (const { name } of dropped) authors = setLine(authors, name, null);
		authors = setLine(authors, line.name, line);
		requests.push({ ...request, line, before, dropped });
	}
	return { authors, requests, build: requests.some(request => !request.refused && !request.isUnchanged) };
}

/** What the build said (cli.ts --result). */
export interface Result {
	entries: { id: string; name: string }[];
	/** Missing in a result of before there were libraries. */
	libraries?: { id: string; version: number }[];
	refused: { author: string; id: string; why: string }[];
	/** The ids nobody looked at yet; missing in an older result. */
	waiting?: string[];
	problems: { who: string; why: string }[];
	unlisted: { author: string; file: string }[];
	/** The libraries without a picture, and why; missing in an older result. */
	bare?: { author: string; id: string; why: string }[];
	/** How each author's build ended, and the commit it looked at. */
	authors: Record<string, string>;
	commits: Record<string, string>;
}

/** Whether the build left some of the author's shaders for a later run. */
export const isUnfinished = (name: string, { authors }: Result, after: Versions): boolean => authors[name] === 'built' && after.authors[name]?.commit === null;

/** Whether the list has a shader of the author at the commit that was built, or still will: what joining takes. */
export function isAccepted(name: string, result: Result, after: Versions): boolean {
	const { authors, commits } = result;
	const isBuilt = authors[name] === 'built' || authors[name] === 'same';
	return isBuilt && (isUnfinished(name, result, after) || [...Object.values(after.shaders), ...Object.values(after.libraries)].some(record => record.author === name && record.commit === commits[name]));
}

/**
 * authors.md after the build: a new or changed line that gave no shader goes, and what was there comes back.
 * An unchanged line goes when its author was built, has no shader and no library, and none left waiting.
 */
export function settle(authorsText: string, requests: Request[], result: Result, after: Versions): string {
	let authors = authorsText;
	// Backwards: a later request may stand on an earlier one's line.
	for (const { line, before, dropped = [], isUnchanged } of requests.toReversed()) {
		if (!line || isUnchanged || isAccepted(line.name, result, after)) continue;
		const isSame = before !== undefined && formatLine(before) === formatLine(line);
		if (isSame) {
			const hasSome = Object.values(after.shaders).some(record => record.author === line.name)
				|| (result.libraries ?? []).some(({ id }) => id.startsWith(`${line.name}/`));
			if (!result.authors[line.name] || hasSome || isUnfinished(line.name, result, after)) continue;
		} else if (before?.address === line.address) continue;
		if (!parseAuthors(authors).authors.some(now => formatLine(now) === formatLine(line))) continue;
		authors = setLine(authors, line.name, isSame ? null : before ?? null);
		for (const other of dropped) authors = setLine(authors, other.name, other);
	}
	return authors;
}

/** Whoever did not ask but has a new commit in this build gets it said too: what a comment says of the list is always so. */
export function unasked(authorsText: string, requests: Request[], result: Result, own: Map<number, Own>): Request[] {
	return parseAuthors(authorsText).authors.flatMap(line => {
		const comment = own.get(line.issue ?? 0);
		const isAsked = requests.some(request => request.number === line.issue || request.line?.name === line.name);
		return comment && !isAsked && result.authors[line.name] === 'built' ? [{ number: line.issue as number, stamp: comment.stamp, line, before: line }] : [];
	});
}
