// The bot's one comment in an issue: its marks, its words and its layout.
import { shaderPage } from '../format/addresses.ts';
import { splitAddress, type Author } from './authors.ts';
import { isAccepted, isUnfinished, type Request, type Result } from './join.ts';
import type { Versions } from './versions.ts';

/** A comment as GitHub's REST API gives it. */
export interface Comment {
	id: number;
	issue_url: string;
	body: string;
	user: { login: string } | null;
}

/** The bot's comment in an issue. */
export interface Own {
	id: number;
	/** The moment of the last request it answers. */
	stamp: string;
	/** What it says about the list, without a warning about the last request; null when it says nothing or is an older reply. */
	state: string | null;
}

// `state` can hold neither mark: `plain` leaves no `<` of a stranger's.
const LIST = '<!-- list -->';
const OWN = /(?:<!-- list -->\n([^]*?)\n\n)?<!-- checked ([0-9TZ:.+-]+) -->\s*$/;
export const stampIn = (comment: string): string => OWN.exec(comment)?.[2] ?? '';

/** The bot's comment of each issue: the newest with the mark that the workflow's own account wrote. A person's says nothing. */
export function ownComments(comments: Comment[]): Map<number, Own> {
	const own = new Map<number, Own>();
	for (const { id, issue_url, body, user } of comments.toSorted((a, b) => a.id - b.id)) {
		const [, state = null, stamp] = OWN.exec(body) ?? [];
		// No person's login has brackets.
		if (stamp && user?.login === 'github-actions[bot]') own.set(Number(issue_url.split('/').at(-1)), { id, stamp, state });
	}
	return own;
}

export const BROKE = '**Something went wrong**, so nothing was checked. Tap the box above to try again.';
// A run that broke once the build had said what it found may or may not have committed and published it.
export const BROKE_LATE = '**Something went wrong** after the check, so the site may not show this yet. Tap the box above to try again.';
export const BROKE_CLOSED = '**Something went wrong**, so your shaders may still be on the site. Tap the box above to try again.';

/** The most of one stranger's name, sentence or reason that a comment repeats, and of all of them: GitHub takes 65536 characters. */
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

/** Words of a comment. Whatever is put into `say` is made plain, unless `say` or `names` made it. */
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
const list = <T>(items: T[], show: (item: T) => Words): Words => new Words([...some(items).map(item => show(item).text), ...items.length > MOST ? [`and ${items.length - MOST} more`] : []].join(', '));
const names = (items: string[]): Words => list(items, item => say`${item}`);

const short = (commit: string): string => commit.slice(0, 7);
const nameOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** What a run knows when it writes the comments. */
export interface Outcome {
	/** What the build said; null when there was none, or it broke before it could. */
	result: Result | null;
	hasBroken: boolean;
	before: Versions;
	after: Versions;
	/** The ids that are taken off after a report. */
	hidden: ReadonlySet<string>;
	/** The address of the site, and the moment of the check. */
	site: string;
	at: string;
}

const moment = (at: string): string => `${new Date(at).toUTCString().slice(5, 22)} UTC`;
const join = (paragraphs: Words[], by = '\n\n'): Words => new Words(paragraphs.map(words => words.text).join(by));

/** The ids of an author's shaders on record that are not hidden. */
const idsOf = (name: string, { shaders }: Versions, { hidden }: Outcome): string[] => Object.keys(shaders).filter(id => shaders[id]?.author === name && !hidden.has(id));

/** What needs its author: the only thing in colour. */
const warning = (...paragraphs: Words[]): Words => new Words(`> [!WARNING]\n${join(paragraphs).text.replace(/^/gm, '> ')}`);

const FIX = say`Push the fix, then tap the box above.`;
const inTheList = (count: number): string => !count ? 'Not in the list' : count === 1 ? '1 shader is in the list' : `${count} shaders are in the list`;
const LEAVE = say`Close this issue to take them off, reopen it to bring them back.`;

const linked = (text: string, address: string): Words => new Words(`[${plain(text)}](<${address}>)`);
const pageOf = (path: string, { site }: Outcome): string => `${site.replace(/\/*$/, '/')}${path}`;
function commitLink({ address }: Author, commit: string): Words {
	const split = splitAddress(address);
	const shown = `\`${short(commit)}\``;
	return new Words('error' in split ? shown : `[${shown}](<${split.clone.replace(/\.git$/, '')}/commit/${commit}>)`);
}

/** Where the author's shaders are to be seen, and what they were made from. Their names hold only what an address takes as it is (authors.ts). */
const seeThem = (line: Author, commit: string | null, outcome: Outcome): Words =>
	say`${linked('See them on the site', pageOf(`by/${line.name}/`, outcome))}${commit ? say`, from commit ${commitLink(line, commit)}` : ''}`;

const HIDDEN = say`What your README lists was taken off after a report.`;

/** How things stand after the last check, from what is on record. */
function standing(line: Author, outcome: Outcome, said: string | null): Words[] {
	const { before } = outcome;
	const commit = before.authors[line.name]?.commit ?? '';
	const count = idsOf(line.name, before, outcome).length;
	const heading = `### ${inTheList(count)}`;
	// What was said of this commit stays, as only the build knows what it refused.
	if (said && new RegExp(`^${heading}\\b`).test(said) && said.includes(short(commit))) return [new Words(said)];
	return count ? [new Words(heading), seeThem(line, commit, outcome), LEAVE] : [new Words(heading), say`Commit ${commitLink(line, commit)}: ${HIDDEN}`];
}

/** What the build found for a line; null when it says nothing of it, which is the build's fault. */
function found(request: Request & { line: Author }, result: Result, outcome: Outcome): Words[] | null {
	const { line, dropped = [] } = request;
	const { before, after } = outcome;
	const author = line.name;
	const commit = result.commits[author] ?? '';
	const had = [author, ...dropped.map(other => other.name)].flatMap(name => idsOf(name, before, outcome));
	// Also the first shaders of a line that had none yet.
	const isJoin = request.before?.issue !== request.number || !had.length;
	const own = result.entries.filter(entry => entry.id.startsWith(`${author}/`));
	const fresh = own.filter(({ id }) => after.shaders[id]?.commit === commit);
	const refused = result.refused.filter(refusal => refusal.author === author);
	const isOpen = isUnfinished(author, result, after);

	const about: Words[] = [];
	if (own.length) about.push(seeThem(line, fresh.length ? commit : null, outcome));
	if (!isJoin) {
		const pages = (entries: Result['entries']): Words => list(entries, ({ id, name }) => linked(name, pageOf(shaderPage(id), outcome)));
		const added = fresh.filter(({ id }) => !before.shaders[id]);
		const updated = fresh.filter(({ id }) => before.shaders[id] && before.shaders[id].sha256 !== after.shaders[id]?.sha256);
		const gone = isAccepted(author, result, after) ? had.filter(id => !after.shaders[id] && !after.moved[id]) : [];
		if (updated.length) about.push(say`Updated in this commit: ${pages(updated)}`);
		if (added.length) about.push(say`New in this commit: ${pages(added)}`);
		if (gone.length) about.push(say`Taken off: ${names(gone.map(nameOf))}`);
	}

	const wrong: Words[] = [];
	if (refused.length) {
		// A shader is named as its README line does, where the list still has it. Refusals with one reason are said once.
		const called = (id: string): string => own.find(entry => entry.id === id)?.name ?? nameOf(id);
		const reasons = new Map<string, string[]>();
		for (const { id, why } of refused) reasons.set(why, [...reasons.get(why) ?? [], called(id)]);
		const lines = some([...reasons]).map(([why, ids]) => say`**${names(ids)}**: ${why}`);
		wrong.push(lines.length === 1 ? join(lines) : join(lines.map(one => say`- ${one}`), '\n'));
		const kept = refused.filter(({ id }) => after.shaders[id]).map(({ id }) => called(id));
		if (kept.length) wrong.push(say`The list keeps the last good version${kept.length < refused.length ? say` of ${names(kept)}` : ''}.`);
		wrong.push(FIX);
	} else if (!fresh.length && !isOpen) {
		const problem = result.problems.find(({ who }) => who === `**${author}**`);
		if (problem) wrong.push(say`${commit ? say`Commit ${commitLink(line, commit)}` : 'Your repository'} cannot be used: ${problem.why}`, ...own.length ? [say`The list keeps what it has.`] : [], FIX);
		// All was looked at, and nothing refused: what is listed is hidden.
		else if (after.authors[author]?.commit === commit) about.push(say`Commit ${commitLink(line, commit)}: ${HIDDEN}`);
		else return null;
	}
	if (isOpen) wrong.push(say`Some shaders are not drawn yet. Tap the box above to go on.`);

	const need = refused.length ? `, ${refused.length} ${refused.length === 1 ? 'needs' : 'need'} a fix` : '';
	const unlisted = result.unlisted.filter(one => one.author === author).map(one => one.file);
	return [
		new Words(`### ${inTheList(own.length)}${own.length ? need : ''}`),
		...wrong.length ? [warning(...wrong)] : [],
		...about,
		...unlisted.length ? [say`Not listed, as your README has no line for ${unlisted.length === 1 ? 'it' : 'them'}: ${names(unlisted)}`] : [],
		...own.length ? [LEAVE] : [],
	];
}

/** The bot's comment after a request: a warning when the last request came to nothing, then how things stand. `said` is what it said of that before. */
export function commentOn(request: Request, outcome: Outcome, said: string | null): string {
	const { closed, refused, line, isUnchanged } = request;
	const { result, hasBroken, before, at } = outcome;
	let trouble: Words | null = null;
	let now: Words[] | null = null;
	if (refused) {
		const why = say`${refused} Change this issue to try again.`;
		if (request.isListed) trouble = say`${why} The list keeps what it has.`;
		else now = [new Words(`### ${inTheList(0)}`), warning(why)];
	} else if (closed) {
		const count = closed.flatMap(name => idsOf(name, before, outcome)).length;
		if (hasBroken || !result) trouble = new Words(BROKE_CLOSED);
		else now = [say`### Off the list`, say`${count > 1 ? `Your ${count} shaders are` : count ? 'Your shader is' : 'Your shaders are'} off the site. Reopen this issue to bring them back.`];
	} else if (line) {
		if (isUnchanged) now = standing(line, outcome, said && withoutCheck(said));
		else if (result) now = found({ ...request, line }, result, outcome);
		if (hasBroken || !now) trouble = new Words(now ? BROKE_LATE : BROKE);
	}
	const state = now ? `${join(now).text.slice(0, MOST_REPLY)}${CHECKED}${moment(at)}${isUnchanged ? ', nothing new' : ''}` : said;
	const parts = [
		...trouble ? [warning(trouble, say`Tried ${moment(at)}`).text] : [],
		...state ? [`${LIST}\n${state}`] : [],
	];
	return `${parts.join('\n\n')}\n\n<!-- checked ${request.stamp} -->\n`;
}

// The last paragraph of what is said of the list.
const CHECKED = '\n\nChecked ';
const withoutCheck = (state: string): string => state.slice(0, state.lastIndexOf(CHECKED));
