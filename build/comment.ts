// The bot's one comment in an issue: its marks, its words and its layout.
import { shaderPage } from '../format/addresses.ts';
import { splitAddress, type Author } from './authors.ts';
import { idsOf, isAccepted, isUnfinished, type Request, type Result } from './join.ts';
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
	/** The part about the list, which only a run that went through writes; null in an older reply, or when there was none yet. */
	list: string | null;
	/** The commit that part is about, and how many shaders it counts. */
	commit?: string;
	count: number;
}

// `list` can hold neither mark: `plain` leaves no `<` of a stranger's.
const OWN = /(<!-- list(?: (\w+) (\d+))? -->\n[^]*?)?(?:\n\n)?<!-- checked ([0-9TZ:.+-]+) -->\s*$/;
export const stampIn = (comment: string): string => OWN.exec(comment)?.[4] ?? '';

/** The bot's comment of each issue: the newest with the mark that the workflow's own account wrote. A person's says nothing. */
export function ownComments(comments: Comment[]): Map<number, Own> {
	const own = new Map<number, Own>();
	for (const { id, issue_url, body, user } of comments.toSorted((a, b) => a.id - b.id)) {
		const [, list = null, commit, count, stamp] = OWN.exec(body) ?? [];
		// No person's login has brackets.
		if (stamp && user?.login === 'github-actions[bot]') own.set(Number(issue_url.split('/').at(-1)), { id, stamp, list, commit, count: Number(count) });
	}
	return own;
}

// What was done until it broke is not known, so the next request does all of it again (plan).
export const BROKE = '**Something went wrong.** Tap the box above to try again.';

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

/** What needs its author: the only thing in colour. */
const warning = (...paragraphs: Words[]): Words => new Words(`> [!WARNING]\n${join(paragraphs).text.replace(/^/gm, '> ')}`);

const FIX = say`Push the fix, then tap the box above.`;
function inTheList(shaders: number, libraries = 0): string {
	const count = shaders || libraries;
	const what = shaders ? ['shader', 'shaders'] : ['library', 'libraries'];
	return !count ? 'Not in the list' : count === 1 ? `1 ${what[0]} is in the list` : `${count} ${what[1]} are in the list`;
}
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

/** What the build found for a line, as the part about the list; null when it says nothing of it, which is the build's fault. */
function found(request: Request & { line: Author }, result: Result, outcome: Outcome): string | null {
	const { line, dropped = [] } = request;
	const { before, after } = outcome;
	const author = line.name;
	const commit = result.commits[author] ?? '';
	const had = [author, ...dropped.map(other => other.name)].flatMap(name => idsOf(name, before, outcome.hidden));
	// Also the first shaders of a line that had none yet.
	const isJoin = request.before?.issue !== request.number || !had.length;
	const own = result.entries.filter(entry => entry.id.startsWith(`${author}/`));
	const fresh = own.filter(({ id }) => after.shaders[id]?.commit === commit);
	const refused = result.refused.filter(refusal => refusal.author === author);
	const isOpen = isUnfinished(author, result, after);

	const about: Words[] = [];
	if (own.length) about.push(seeThem(line, fresh.length ? commit : null, outcome));
	const libraries = (result.libraries ?? []).filter(({ id }) => id.startsWith(`${author}/`));
	if (libraries.length) about.push(say`Libraries: ${list(libraries, ({ id, version }) => say`${nameOf(id)} (version ${String(version)})`)}`);
	for (const { id, why } of some((result.bare ?? []).filter(one => one.author === author))) about.push(say`**${nameOf(id)}** has no picture: ${why}.`);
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
		// An author may have libraries alone: they are said above, and nothing is wrong.
		const problem = result.problems.find(({ who }) => who === `**${author}**`);
		if (problem) wrong.push(say`${commit ? say`Commit ${commitLink(line, commit)}` : 'Your repository'} cannot be used: ${problem.why}`, ...own.length || libraries.length ? [say`The list keeps what it has.`] : [], FIX);
		// All was looked at, and nothing refused: what is listed is hidden.
		else if (!libraries.length) {
			if (after.authors[author]?.commit !== commit) return null;
			about.push(say`Commit ${commitLink(line, commit)}: ${HIDDEN}`);
		}
	}
	const waiting = (result.waiting ?? []).filter(id => id.startsWith(`${author}/`));
	if (waiting.length) wrong.push(say`Not looked at yet, as the time was up: ${names(waiting.map(nameOf))}. If they still wait after a few taps, your files take too long to read: make them smaller, or fewer.`);
	if (isOpen) wrong.push(say`Some shaders are not drawn yet, or some libraries not checked. Tap the box above to go on.`);

	const need = refused.length ? `, ${refused.length} ${refused.length === 1 ? 'needs' : 'need'} a fix` : '';
	const unlisted = result.unlisted.filter(one => one.author === author).map(one => one.file);
	return aboutList([
		new Words(`### ${inTheList(own.length, libraries.length)}${own.length || libraries.length ? need : ''}`),
		...wrong.length ? [warning(...wrong)] : [],
		...about,
		...unlisted.length ? [say`Not listed, as your README has no line for ${unlisted.length === 1 ? 'it' : 'them'}: ${names(unlisted)}`] : [],
		...own.length || libraries.length ? [LEAVE] : [],
	], outcome, commit && ` ${commit} ${own.length}`);
}

/** The part about the list, which later comments keep; `of` is the commit it is about and the count. */
const aboutList = (paragraphs: Words[], { at }: Outcome, of = ''): string => `<!-- list${of} -->\n${join(paragraphs).text.slice(0, MOST_REPLY)}\n\nChecked ${moment(at)}`;

/** The bot's comment after a request: a warning when it came to nothing, then how things stand. `said` is the part about the list as it was. */
export function commentOn(request: Request, outcome: Outcome, said: string | null): string {
	const { closed, refused, line, isUnchanged } = request;
	const { result, hasBroken, before, hidden, at } = outcome;
	let trouble: Words | null = null;
	let list: string | null = null;
	if (refused) {
		const why = say`${refused} Change this issue to try again.`;
		if (request.isListed) trouble = say`${why} The list keeps what it has.`;
		else list = aboutList([new Words(`### ${inTheList(0)}`), warning(why)], outcome);
	} else if (isUnchanged) {
		list = said?.replace(/.*$/, `Checked ${moment(at)}`) ?? null;
	} else {
		if (result && !hasBroken) {
			const count = closed?.flatMap(name => idsOf(name, before, hidden)).length;
			// Libraries keep their record when they leave the list, so they are not counted.
			const isCodeOnly = !count && closed?.some(name => Object.values(before.libraries).some(record => record.author === name));
			const what = count ? count > 1 ? `Your ${count} shaders are` : 'Your shader is' : isCodeOnly ? 'Your libraries are' : 'Your shaders are';
			if (closed) list = aboutList([say`### Off the list`, say`${what} off the site. Reopen this issue to bring them back.`], outcome);
			else if (line) list = found({ ...request, line }, result, outcome);
		}
		if (!list) trouble = new Words(BROKE);
	}
	const parts = [trouble && warning(trouble, say`Tried ${moment(at)}`).text, list ?? said, `<!-- checked ${request.stamp} -->\n`];
	return parts.filter(part => part !== null).join('\n\n');
}
