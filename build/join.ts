// Joining the list by an issue. The issue is the request and is never written to: a line of authors.md that
// ends in its number is what it asked for, and every reply carries the moment of the request it answers,
// so that any run finds what is still waiting, whichever event started it.
import { addressProblem, parseAuthors, splitAddress, resolveAddress, type Author, type BranchList } from './authors.ts';
import { CHECKS } from './checks.ts';
import { remoteHead } from './fetch.ts';
import { firstLine, messageOf } from './text.ts';
import type { Versions } from './versions.ts';

/** An issue as the workflow's GraphQL query gives it. */
export interface Issue {
	number: number;
	title: string;
	body: string;
	state: 'OPEN' | 'CLOSED';
	createdAt: string;
	lastEditedAt: string | null;
	closedAt: string | null;
	/** null for a deleted account. */
	author: { login: string } | null;
	timelineItems: { nodes: { createdAt?: string }[] };
	comments: { nodes: { body: string; author: { __typename: string; login: string } | null }[] };
}

/** What one waiting issue asks, and what was found out without its repository's files. */
export interface Request {
	number: number;
	/** The moment of the request: its reply carries it. */
	stamp: string;
	/** The reply, when there is nothing to build. */
	reply?: string;
	/** The line of authors.md that is checked. */
	line?: Author;
	head?: string;
	/** The line it replaces or adds to: brought back when the new one gives no shader. */
	before?: Author;
	/** The names of the lines a closed issue took away. */
	closed?: string[];
}

/** The words of the box, which also tell a sign-up issue from any other. */
export const BOX = 'Tap this box';
const AGAIN = 'Upload the fix, then tap the box above.';
export const BROKE = '**Something went wrong**, so nothing was checked. Tap the box above to try again.';
const MARK = /<!-- checked ([0-9TZ:.+-]+) -->/;

export const marked = (reply: string, stamp: string): string => `${reply}\n\n<!-- checked ${stamp} -->\n`;

const isSignUp = ({ title, body }: Issue): boolean => /^Add [^\s/]+\/[^\s/]+$/.test(title.trim()) || body.includes(BOX);

/** The last thing its author did with it: opened, edited, closed or reopened. */
function stampOf({ state, createdAt, lastEditedAt, closedAt, timelineItems }: Issue): string {
	const moved = state === 'CLOSED' ? closedAt : timelineItems.nodes.at(-1)?.createdAt;
	return [createdAt, lastEditedAt, moved].filter(at => typeof at === 'string').sort().at(-1) as string;
}

/** The moment the last reply of the workflow answered; a stranger's comment says nothing. */
function answered({ comments }: Issue): string {
	const own = comments.nodes.filter(({ author }) => author?.__typename === 'Bot' && author.login === 'github-actions');
	return own.map(({ body }) => MARK.exec(body)?.[1]).filter(at => at !== undefined).sort().at(-1) ?? '';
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
}

/** What the waiting issues ask, oldest request first. Asks the hosts for branches and commits, and reads no repository. */
export function plan(issues: Issue[], authorsText: string, versions: Versions, branches?: BranchList): Plan {
	let authors = authorsText;
	const requests: Request[] = [];
	const waiting = issues.filter(issue => isSignUp(issue) && stampOf(issue) > answered(issue));
	for (const issue of waiting.sort((a, b) => stampOf(a).localeCompare(stampOf(b)) || a.number - b.number)) {
		const request: Request = { number: issue.number, stamp: stampOf(issue) };
		const listed = parseAuthors(authors).authors;
		const own = listed.filter(line => line.issue === issue.number);
		if (issue.state === 'CLOSED') {
			if (!own.length) continue;
			for (const { name } of own) authors = setLine(authors, name, null);
			requests.push({ ...request, closed: own.map(line => line.name) });
			continue;
		}
		const login = issue.author?.login ?? '';
		const given = addressIn(issue.body, login);
		const refuse = (why: string): void => { requests.push({ ...request, reply: `**Not in the list:** ${why}\n\n${own.length ? 'What the list has stays. ' : ''}Change this issue to try again.` }); };
		if ('problem' in given) {
			refuse(given.problem);
			continue;
		}
		const repository = repositoryOf(given.address);
		const named = listed.find(line => line.name.toLowerCase() === login.toLowerCase());
		const before = listed.find(line => repositoryOf(line.address) === repository) ?? own[0];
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
			requests.push({ ...request, reply: `**Unchanged:** commit \`${short(head)}\` was checked before.` });
			continue;
		}
		authors = setLine(authors, line.name, line);
		requests.push({ ...request, line, head, before });
	}
	return { authors, requests };
}

/** Whether the list has a shader of the request's line at its commit: what joining takes. */
const isAccepted = ({ line, head }: Request, { shaders }: Versions): boolean => Object.values(shaders).some(record => record.author === line?.name && record.commit === head);

/** authors.md after the build: a new or changed line that gave no shader goes, and what was there comes back. */
export function settle(authorsText: string, requests: Request[], after: Versions): string {
	let authors = authorsText;
	for (const request of requests) {
		const { line, before } = request;
		if (!line || isAccepted(request, after) || before?.address === line.address) continue;
		authors = setLine(authors, line.name, before ?? null);
	}
	return authors;
}

/** What the build said (cli.ts --result). */
export interface Result {
	entries: { id: string; name: string }[];
	refused: { author: string; id: string; why: string }[];
	problems: { who: string; why: string }[];
	unlisted: { author: string; file: string }[];
}

const short = (commit: string): string => commit.slice(0, 7);

/** A stranger's words in a comment: no markup, no mention, no reference to an issue. */
const plain = (text: string): string => text.replace(/[\\`*_[\]~|]/g, '\\$&').replace(/</g, '&lt;').replace(/([@#])(?=\w)/g, '$1\u200b');

const MOST = 20;
const some = (items: string[]): string[] => items.length > MOST ? [...items.slice(0, MOST), `and ${items.length - MOST} more`] : items;
const names = (items: string[]): string => some(items.map(plain)).join(', ');
const nameOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** The reply to a request that was built. */
export function replyTo(request: Request, result: Result, before: Versions, after: Versions): string {
	const { line, head = '', closed } = request;
	const had = (author: string): [string, Versions['shaders'][string]][] => Object.entries(before.shaders).filter(([, record]) => record.author === author);
	if (closed) {
		const gone = closed.flatMap(author => had(author).map(([id]) => nameOf(id)));
		return `**Off the list:**${gone.length ? ` ${names(gone)}.` : ' your shaders.'}\n\nReopen this issue to bring them back.`;
	}
	if (!line) return BROKE;
	const author = line.name;
	const isJoin = !request.before || request.before.issue !== request.number;
	const own = result.entries.filter(entry => entry.id.startsWith(`${author}/`));
	const fresh = own.filter(({ id }) => after.shaders[id]?.commit === head);
	const changed = fresh.filter(({ id }) => before.shaders[id]?.sha256 !== after.shaders[id]?.sha256);
	const unchanged = fresh.filter(entry => !changed.includes(entry));
	const refused = result.refused.filter(refusal => refusal.author === author);
	const paragraphs: string[] = [];

	const list = (some: Result['entries']): string => names(some.map(entry => entry.name));
	if (isJoin && fresh.length) paragraphs.push(`**In the list:** ${list(fresh)} (commit \`${short(head)}\`).`);
	else if (changed.length) paragraphs.push(`**Updated:** ${list(changed)} (commit \`${short(head)}\`).${unchanged.length ? ` ${list(unchanged)} ${unchanged.length === 1 ? 'is' : 'are'} unchanged.` : ''}`);
	else if (fresh.length && !refused.length) paragraphs.push(`**Unchanged:** ${list(fresh)} (commit \`${short(head)}\`).`);
	const removed = had(author).map(([id]) => id).filter(id => !after.shaders[id] && !after.moved[id]);
	if (!isJoin && removed.length && isAccepted(request, after)) paragraphs.push(`**Off the list:** ${names(removed.map(nameOf))}.`);

	// A shader is named as its README line does, where the list still has it. Refusals with one reason are said once.
	const called = (id: string): string => own.find(entry => entry.id === id)?.name ?? nameOf(id);
	const reasons = new Map<string, string[]>();
	for (const { id, why } of refused) reasons.set(why, [...reasons.get(why) ?? [], called(id)]);
	if (refused.length) {
		const kept = refused.map(({ id }) => after.shaders[id]).filter(record => record !== undefined);
		paragraphs.push(`**${kept.length ? 'Not updated' : 'Not in the list'}:** ${names(refused.map(({ id }) => called(id)))} (commit \`${short(head)}\`).`);
		for (const [why, ids] of some([...reasons.keys()]).map(why => [why, reasons.get(why)] as const)) paragraphs.push(ids && reasons.size > 1 ? `${names(ids)}: ${plain(why)}` : plain(why));
		const old = kept[0];
		paragraphs.push(old ? `The list keeps the version from \`${short(old.commit)}\`. ${AGAIN}` : AGAIN);
	} else if (!fresh.length) {
		const problem = result.problems.find(({ who }) => who === `**${author}**`);
		// Without a reason it was the build's fault, not the repository's.
		if (!problem) return BROKE;
		paragraphs.push(`**${isJoin ? 'Not in the list' : 'Not updated'}:** ${plain(problem.why)}`, AGAIN);
	} else if (after.authors[author]?.commit !== head) {
		paragraphs.push('Some shaders could not be drawn this time. Tap the box above to try again.');
	}

	const unlisted = result.unlisted.filter(one => one.author === author).map(one => one.file);
	if (unlisted.length) paragraphs.push(`**Not in the list:** ${names(unlisted)}. Your README has no line for ${unlisted.length === 1 ? 'it' : 'them'}.`);
	if (isJoin && fresh.length) paragraphs.push('Close this issue to take them off, reopen it to bring them back.');
	return paragraphs.join('\n\n');
}
