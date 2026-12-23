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
	/** The line it replaces or adds to, and the issue's other lines, which it takes away: brought back when the new one gives no shader. */
	before?: Author;
	dropped?: Author[];
	/** The names of the lines a closed issue took away. */
	closed?: string[];
}

/** The words of the box, which also tell a sign-up issue from any other. */
export const BOX = 'Tap this box';
export const BROKE = '**Something went wrong**, so nothing was checked. Tap the box above to try again.';
// A run that broke once the build had said what it found may or may not have committed and published it.
export const BROKE_LATE = '**Something went wrong** after the shaders were checked, so the site may not be up to date. Tap the box above to try again.';
export const BROKE_CLOSED = '**Something went wrong**, so your shaders may still be on the site. Tap the box above to try again.';
const MARK = /<!-- checked ([0-9TZ:.+-]+) -->/;

/** The most of one stranger's name, sentence or reason that a reply repeats, and of a whole reply: GitHub takes 65536 characters. */
const MOST_QUOTED = 500;
const MOST_REPLY = 60_000;

/** A stranger's words in a comment: no markup, no HTML or entity, no link, mention or reference to an issue. */
function plain(text: string): string {
	const cut = text.length > MOST_QUOTED ? `${text.slice(0, MOST_QUOTED)}…` : text;
	return cut.replace(/\s+/g, ' ')
		.replace(/[\\`*_[\]()~|]/g, '\\$&')
		.replace(/&/g, '&amp;').replace(/</g, '&lt;')
		.replace(/:\/\//g, ':\u200b//').replace(/www\./gi, 'www\u200b.')
		.replace(/([@#])(?=[\w-])/g, '$1\u200b').replace(/GH-(?=\d)/gi, '$&\u200b')
		// A backslash does not stop GitHub's math; a span as its documentation gives it does, with a gap so that two never make `$$` around a paragraph.
		.replace(/\$/g, '<span>$$</span>\u200b')
		// Nothing starts a heading, a quote or a list.
		.replace(/^ ?([#>+-])/, '\\$1').replace(/^ ?(\d+)([.)])/, '$1\\$2');
}

/** Words of a reply. Whatever is put into `say` is made plain, unless `say` or `names` made it. */
class Words {
	readonly text: string;
	constructor(text: string) {
		this.text = text;
	}
}

function say(parts: TemplateStringsArray, ...values: (string | Words)[]): Words {
	return new Words(String.raw({ raw: parts }, ...values.map(value => value instanceof Words ? value.text : plain(value))));
}

const MOST = 20;
const some = <T>(items: T[]): T[] => items.slice(0, MOST);
const names = (items: string[]): Words => new Words([...some(items).map(plain), ...items.length > MOST ? [`and ${items.length - MOST} more`] : []].join(', '));

export const marked = (reply: string, stamp: string): string => `${reply.slice(0, MOST_REPLY)}\n\n<!-- checked ${stamp} -->\n`;

const AGAIN = 'Upload the fix, then tap the box above.';
const short = (commit: string): string => commit.slice(0, 7);
const nameOf = (id: string): string => id.slice(id.indexOf('/') + 1);

const hasWords = ({ title, body }: Issue): boolean => /^Add [^\s/]+\/[^\s/]+$/.test(title.trim()) || body.includes(BOX);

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
	/** Whether anything is to be built and published. */
	build: boolean;
}

/** What the waiting issues ask, oldest request first. Asks the hosts for branches and commits, and reads no repository. */
export function plan(issues: Issue[], authorsText: string, versions: Versions, branches?: BranchList): Plan {
	let authors = authorsText;
	const requests: Request[] = [];
	const listedNumbers = new Set(parseAuthors(authorsText).authors.map(line => line.issue));
	// An issue with a line is a sign-up whatever its words are now.
	const waiting = issues.filter(issue => (listedNumbers.has(issue.number) || hasWords(issue)) && stampOf(issue) > answered(issue));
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
		const refuse = (why: string): void => { requests.push({ ...request, reply: say`**Not in the list:** ${why}\n\n${own.length ? 'What the list has stays. ' : ''}Change this issue to try again.`.text }); };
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
			requests.push({ ...request, reply: say`**Unchanged:** commit \`${short(head)}\` was checked before.`.text });
			continue;
		}
		// One issue, one line.
		const dropped = own.filter(other => other.name !== line.name);
		for (const { name } of dropped) authors = setLine(authors, name, null);
		authors = setLine(authors, line.name, line);
		requests.push({ ...request, line, before, dropped });
	}
	return { authors, requests, build: requests.some(request => request.reply === undefined) };
}

/** What the build said (cli.ts --result). */
export interface Result {
	entries: { id: string; name: string }[];
	refused: { author: string; id: string; why: string }[];
	problems: { who: string; why: string }[];
	unlisted: { author: string; file: string }[];
	/** How each author's build ended, and the commit it looked at. */
	authors: Record<string, string>;
	commits: Record<string, string>;
}

/** Whether the build left some of the author's shaders for a later run. */
const isUnfinished = (name: string, { authors }: Result, after: Versions): boolean => authors[name] === 'built' && after.authors[name]?.commit === null;

/** Whether the list has a shader of the author at the commit that was built, or still will: what joining takes. */
function isAccepted(name: string, result: Result, after: Versions): boolean {
	const { authors, commits } = result;
	const isBuilt = authors[name] === 'built' || authors[name] === 'same';
	return isBuilt && (isUnfinished(name, result, after) || Object.values(after.shaders).some(record => record.author === name && record.commit === commits[name]));
}

/**
 * authors.md after the build: a new or changed line that gave no shader goes, and what was there comes back.
 * An unchanged line goes when its author was built, has no shader and none left waiting.
 */
export function settle(authorsText: string, requests: Request[], result: Result, after: Versions): string {
	let authors = authorsText;
	// Backwards: a later request may stand on an earlier one's line.
	for (const { line, before, dropped = [] } of requests.toReversed()) {
		if (!line || isAccepted(line.name, result, after)) continue;
		const isSame = before !== undefined && formatLine(before) === formatLine(line);
		if (isSame) {
			const hasShader = Object.values(after.shaders).some(record => record.author === line.name);
			if (!result.authors[line.name] || hasShader || isUnfinished(line.name, result, after)) continue;
		} else if (before?.address === line.address) continue;
		if (!parseAuthors(authors).authors.some(now => formatLine(now) === formatLine(line))) continue;
		authors = setLine(authors, line.name, isSame ? null : before ?? null);
		for (const other of dropped) authors = setLine(authors, other.name, other);
	}
	return authors;
}

/** The reply to a request that was built; `site` is the address of the site. */
export function replyTo(request: Request, result: Result, before: Versions, after: Versions, site: string): string {
	const { line, closed, dropped = [] } = request;
	const had = (author: string): [string, Versions['shaders'][string]][] => Object.entries(before.shaders).filter(([, record]) => record.author === author);
	if (closed) {
		const gone = closed.flatMap(author => had(author).map(([id]) => nameOf(id)));
		return say`**Off the list:** ${gone.length ? names(gone) : 'your shaders'}.\n\nReopen this issue to bring them back.`.text;
	}
	if (!line) return BROKE;
	const author = line.name;
	const commit = result.commits[author] ?? '';
	// Also the first shaders of a line that had none yet.
	const isJoin = !request.before || request.before.issue !== request.number || ![author, ...dropped.map(other => other.name)].flatMap(had).length;
	const own = result.entries.filter(entry => entry.id.startsWith(`${author}/`));
	const fresh = own.filter(({ id }) => after.shaders[id]?.commit === commit);
	const changed = fresh.filter(({ id }) => before.shaders[id]?.sha256 !== after.shaders[id]?.sha256);
	const unchanged = fresh.filter(entry => !changed.includes(entry));
	const refused = result.refused.filter(refusal => refusal.author === author);
	const paragraphs: Words[] = [];

	const list = (some: Result['entries']): Words => names(some.map(entry => entry.name));
	const at = say`(commit \`${short(commit)}\`)`;
	// The author's own page: their names hold only what an address takes as it is (authors.ts).
	const page = new Words(`${site.replace(/\/*$/, '/')}by/${author}/`);
	if (isJoin && fresh.length) paragraphs.push(say`**In the list:** ${list(fresh)} ${at}. [See them on the site](${page}).`);
	else if (changed.length) {
		// "The other" is all the rest only when nothing was refused or is left for later.
		const isAllTheRest = !refused.length && !isUnfinished(author, result, after);
		const count = String(unchanged.length);
		const rest = !unchanged.length ? ''
			: unchanged.length === 1 ? say` ${isAllTheRest ? 'The other one' : 'One other'} is unchanged.`
				: say` ${isAllTheRest ? say`The other ${count}` : say`${count} others`} are unchanged.`;
		paragraphs.push(say`**Updated:** ${list(changed)} ${at}.${rest}`);
	}
	else if (fresh.length && !refused.length) paragraphs.push(say`**Unchanged:** ${list(fresh)} ${at}.`);
	const removed = [author, ...dropped.map(other => other.name)].flatMap(had).map(([id]) => id).filter(id => !after.shaders[id] && !after.moved[id]);
	if (!isJoin && removed.length && isAccepted(author, result, after)) paragraphs.push(say`**Off the list:** ${names(removed.map(nameOf))}.`);

	// A shader is named as its README line does, where the list still has it. Refusals with one reason are said once.
	const called = (id: string): string => own.find(entry => entry.id === id)?.name ?? nameOf(id);
	const reasons = new Map<string, string[]>();
	for (const { id, why } of refused) reasons.set(why, [...reasons.get(why) ?? [], called(id)]);
	if (refused.length) {
		const old = refused.map(({ id }) => after.shaders[id]).find(record => record !== undefined);
		paragraphs.push(say`**${old ? 'Not updated' : 'Not in the list'}:** ${names(refused.map(({ id }) => called(id)))} ${at}.`);
		for (const [why, ids] of some([...reasons])) paragraphs.push(reasons.size > 1 ? say`${names(ids)}: ${why}` : say`${why}`);
		paragraphs.push(old ? say`The list keeps the version from \`${short(old.commit)}\`. ${AGAIN}` : say`${AGAIN}`);
	} else if (!fresh.length && !isUnfinished(author, result, after)) {
		const problem = result.problems.find(({ who }) => who === `**${author}**`);
		// Without a reason it was the build's fault, not the repository's.
		if (problem) paragraphs.push(say`**${isJoin ? 'Not in the list' : 'Not updated'}:** ${problem.why}`, say`${AGAIN}`);
		// All was looked at, and nothing refused: what is listed is hidden.
		else if (after.authors[author]?.commit === commit) paragraphs.push(say`**Not in the list:** what your README lists was taken off after a report.`);
		else return BROKE;
	}
	if (isUnfinished(author, result, after)) paragraphs.push(say`Some shaders could not be drawn this time. Tap the box above to try again.`);

	const unlisted = result.unlisted.filter(one => one.author === author).map(one => one.file);
	if (unlisted.length) paragraphs.push(say`**Not in the list:** ${names(unlisted)}. Your README has no line for ${unlisted.length === 1 ? 'it' : 'them'}.`);
	if (isJoin && fresh.length) paragraphs.push(say`Close this issue to take them off, reopen it to bring them back.`);
	return paragraphs.map(words => words.text).join('\n\n');
}
