// The build: authors.md and picks.md in, a site and versions.json out.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Day, Entry, Library } from '../format/site.ts';
import { buildAuthor, keepOld, type AuthorResult, type Tally, type Workshop } from './author.ts';
import { addressProblem, codeAddress, describeProblem, parseAuthors, type Author, type BranchList } from './authors.ts';
import { Chrome } from './chrome.ts';
import { GROUPS } from './groups.ts';
import { awayIds, readHidden } from './hidden.ts';
import { withTheirNeeds } from './libraries.ts';
import { writeLists } from './lists.ts';
import { Loader } from './loader.ts';
import { resolvePicks, type Picked } from './picks.ts';
import { Previous, Site } from './site.ts';
import { assignFolders } from './subjects.ts';
import { firstLine, messageOf, oneLine } from './text.ts';
import { formatVersions, readVersions, type Versions } from './versions.ts';

export interface BuildOptions {
	authorsFile: string;
	picksFile?: string;
	/** The shaders that are taken off, by their ids. */
	hiddenFile?: string;
	/** Read, and written unless `only`. */
	versionsFile?: string;
	out: string;
	/** The folder of the site as it was. */
	previous?: string;
	/** The most shaders that are drawn in this run. */
	atMost?: number;
	/** Which author is built first, counted round the list: another in each run, so that nobody is always behind the run's time. */
	turn?: number;
	/** A proposed change: the lines of authors.md to build, and nothing else. */
	only?: string;
	/** The https address of the list's own repository, which the page links to; without it there is no link. */
	repository?: string;
	/** The https address where a shader is reported, with `{id}` in place of its id. */
	reportAt?: string;
	/** Where the clones go: a temporary folder unless given. */
	work?: string;
	/** The day `since` and `changed` are: today unless given. */
	today?: Day;
	chrome?: Chrome;
	loader?: Loader;
	/** A clock in ms; the time since the start unless given. */
	now?: () => number;
	branches?: BranchList;
	/** Gets one line at a time, also where strangers' words are in it (oneLine). */
	log?(line: string): void;
}

export interface Report extends Tally {
	entries: Entry[];
	libraries: Library[];
	refused: { author: string; id: string; why: string }[];
	/** The shaders and libraries that the time was too short to look at. */
	waiting: string[];
	/** Shaders listed in no folder of Explore, and why, for their author. */
	notes: { who: string; why: string }[];
	/** What of a shader's explanation is not in its ZIP, and why, for their author. */
	leftOut: { who: string; why: string }[];
	/** Libraries of which older versions are no longer kept, and why. */
	forgotten: { id: string; why: string }[];
	/** Libraries listed without a picture, and what their author has to do for one. */
	bare: { author: string; id: string; why: string }[];
	/** Shaders shown with their author's picture, as the build could not draw them. */
	ownPictures: { who: string; why: string }[];
	/** The .frag files of an author that no README line names and no listed shader reads. */
	unlisted: { author: string; file: string }[];
	/** What is wrong with an author's line, or an author's repository, in Markdown. */
	problems: { who: string; why: string }[];
	authors: Record<string, AuthorResult['status']>;
	/** The commit of each author that was looked at. */
	commits: Record<string, string>;
}

/** How long a run reads and draws shaders and checks libraries, well under the 180 minutes its job has; what is left waits for the next. */
const MOST_RUN_MINUTES = 120;

export async function build(options: BuildOptions): Promise<Report> {
	const { out, only, previous: previousDir, versionsFile } = options;
	const log = (message: string): void => options.log?.(oneLine(message));
	const today = options.today ?? new Date().toISOString().slice(0, 10);
	if (!/^\d{4}-\d\d-\d\d$/.test(today)) throw new Error('--today is a day: YYYY-MM-DD');
	if (previousDir && path.resolve(previousDir) === path.resolve(out)) throw new Error('--out and --previous are the same folder');
	const repository = options.repository?.replace(/\/+$/, '');
	if (repository && addressProblem(repository)) throw new Error(`--repository: ${addressProblem(repository)}`);
	const reportAt = options.reportAt ?? null;
	if (reportAt && (!reportAt.includes('{id}') || addressProblem(reportAt.replace('{id}', 'id')))) throw new Error('--report is an https address with {id} in it');

	const now = options.now ?? (() => performance.now());
	const report: Report = { entries: [], libraries: [], refused: [], waiting: [], unlisted: [], notes: [], leftOut: [], forgotten: [], bare: [], ownPictures: [], problems: [], authors: {}, commits: {}, drawn: 0, reused: 0, deferred: 0 };
	const listed = parseAuthors(fs.readFileSync(options.authorsFile, 'utf8'));
	for (const problem of listed.problems) log(describeProblem(problem));
	const isWhole = only === undefined;
	const versions = readVersions(versionsFile);
	if (isWhole) forgetUnlisted(versions, listed.authors);
	// A hidden shader that its author renamed stays hidden, under the new id.
	const hiddenIds = readHidden(options.hiddenFile);
	const hidden = awayIds(hiddenIds, versions.moved);
	let authors = listed.authors;
	if (isWhole) report.problems.push(...listed.problems.map(problem => ({ who: 'authors.md', why: describeProblem(problem) })));
	else authors = proposedAuthors(only, listed.authors, report);

	const loader = options.loader ?? new Loader();
	const previous = new Previous(previousDir ?? null);
	emptyOut(out);
	const site = new Site(out, previous);
	const work = options.work ?? fs.mkdtempSync(path.join(os.tmpdir(), 'community-work-'));
	const chrome = options.chrome ?? new Chrome();
	const shop: Workshop = {
		versions,
		previous,
		site,
		chrome,
		loader,
		work,
		today,
		now,
		until: now() + MOST_RUN_MINUTES * 60_000,
		branches: options.branches,
		budget: options.atMost ?? Infinity,
		hidden,
		tally: report,
		log,
		problem: (author, why) => report.problems.push({ who: `**${author}**`, why: oneLine(why) }),
		note(author, why) {
			report.notes.push({ who: `**${author}**`, why: oneLine(why) });
			log(`${author}: ${why}`);
		},
		leftOut(author, why) {
			report.leftOut.push({ who: `**${author}**`, why: oneLine(why) });
			log(`${author}: ${why}`);
		},
		forgot(id, why) {
			report.forgotten.push({ id: oneLine(id), why: oneLine(why) });
			log(`${id}: ${why}`);
		},
		bare(author, id, why) {
			report.bare.push({ author, id: oneLine(id), why: oneLine(why) });
			log(`${id} has no picture: ${why}`);
		},
		ownPicture(author, why) {
			report.ownPictures.push({ who: `**${author}**`, why: oneLine(why) });
			log(`${author}: ${why}`);
		},
		seen: (author, commit) => { report.commits[author] = commit; },
		unlisted: (author, file) => report.unlisted.push({ author, file: oneLine(file) }),
		refuse(id, why) {
			report.refused.push({ author: firstPart(id), id: oneLine(id), why: oneLine(why) });
			log(`refused ${id}: ${why}`);
		},
		wait(id) {
			report.waiting.push(oneLine(id));
			report.deferred++;
		},
	};
	// The entries stay in the order of the list, whoever is built first.
	const built: Entry[][] = [];
	const code: Library[][] = [];
	try {
		for (let step = 0; step < authors.length; step++) {
			const at = ((options.turn ?? 0) + step) % authors.length;
			const author = authors[at] as Author;
			const result = await buildOrKeep(author, shop);
			report.authors[author.name] = result.status;
			built[at] = result.entries;
			code[at] = result.libraries;
		}
	} finally {
		chrome.close();
		loader.close();
		if (!options.work) fs.rmSync(work, { recursive: true, force: true });
	}

	const entries = withStanding(built.flat(), versions);
	assignFolders(entries, versions);
	// A proposed change is built alone, so what others have is not known.
	const libraries = isWhole ? withTheirNeeds(code.flat(), versions, shop.refuse) : code.flat();
	const ids = new Set(entries.map(entry => entry.id));
	// A rename found in this run counts too.
	const away = awayIds(hiddenIds, versions.moved);
	if (isWhole) forgetMovesToNowhere(versions, new Set([...ids, ...libraries.map(({ id }) => id), ...away]));
	const picks = readPicks(options.picksFile, listed.authors, ids, isWhole ? log : () => {});
	writeLists(site, { entries, libraries, picks, groups: GROUPS, moved: Object.fromEntries(Object.entries(versions.moved).filter(([, to]) => !away.has(to))), authors: authors.map(author => author.name), add: repository ? `${repository}#add-your-shaders` : null, report: reportAt });
	site.prune(entries, libraries);
	if (isWhole && versionsFile) fs.writeFileSync(versionsFile, formatVersions(versions));
	if (report.deferred) log(`${report.deferred} shaders or libraries wait for the next run`);
	report.entries = entries;
	report.libraries = libraries;
	return report;
}

const firstPart = (id: string): string => id.slice(0, id.indexOf('/'));

/** A fault nobody foresaw is this author's failure, and nobody else's. */
async function buildOrKeep(author: Author, shop: Workshop): Promise<AuthorResult> {
	try {
		return await buildAuthor(author, shop);
	} catch (thrown) {
		return keepOld(author, shop, 'failed', `an unforeseen fault (${firstLine(messageOf(thrown))}); nothing of this author was changed`);
	}
}

/** The authors on the lines of a proposed change. Only what is wrong with those lines is the proposal's problem. */
function proposedAuthors(only: string, listed: Author[], report: Report): Author[] {
	const proposed = parseAuthors(only);
	const lines = only.split(/\r?\n/);
	for (const { line, why } of proposed.problems) report.problems.push({ who: `\`${(lines[line - 1] ?? '').trim()}\``, why });
	const isSame = (a: Author, b: Author): boolean => a.name === b.name && a.address === b.address;
	for (const author of proposed.authors) {
		if (listed.some(other => isSame(author, other))) continue;
		report.problems.push({ who: `\`- [${author.name}](${author.address})\``, why: `the name "${author.name}" is taken by an earlier line` });
	}
	return listed.filter(author => proposed.authors.some(other => isSame(author, other)));
}

/** Who is not on the list any more goes, with all that hung on them. */
function forgetUnlisted(versions: Versions, authors: Author[]): void {
	const names = new Set(authors.map(author => author.name));
	for (const name of Object.keys(versions.authors)) if (!names.has(name)) delete versions.authors[name];
	for (const [id, { author }] of Object.entries(versions.shaders)) if (!names.has(author)) delete versions.shaders[id];
}

function forgetMovesToNowhere({ moved }: Versions, ids: ReadonlySet<string>): void {
	for (const [from, to] of Object.entries(moved)) if (!ids.has(to)) delete moved[from];
}

/** The entries with what hangs on their ids, which is in versions.json, whoever built the entry. The order of the fields is the order in the files. */
function withStanding(entries: Entry[], { shaders }: Versions): Entry[] {
	return entries.flatMap(entry => {
		const record = shaders[entry.id];
		if (!record) return [];
		const { id, name, line, author, repository, commit, entry: runs, licence, licenceText, groups, tags = [], passes, picture, square, run, zip } = entry;
		const { likes, dislikes, comments, opens, since, changed } = record;
		return [{
			id, name, line, author, repository, commit, code: codeAddress(repository, record.commit, record.file), entry: runs, licence, licenceText, groups, tags, subject: record.subject ?? null, folder: '', passes, picture, square, run: run ?? null, zip,
			// People like and comment at the author's repository.
			likes, dislikes, comments, opens, talk: repository, since, changed,
		}];
	});
}

function readPicks(file: string | undefined, authors: Author[], ids: ReadonlySet<string>, log: (note: string) => void): Picked[] {
	const text = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	const notes: string[] = [];
	const picks = resolvePicks(text, authors, id => ids.has(id), notes);
	for (const note of notes) log(note);
	return picks;
}

/** `out` is emptied for the new site: only when it is empty or is a site of ours (it has our index.json). */
function emptyOut(out: string): void {
	const stat = fs.statSync(out, { throwIfNoEntry: false });
	if (!stat) return;
	if (!stat.isDirectory()) throw new Error(`--out ${out} is a file`);
	if (fs.readdirSync(out).length && !isSite(path.join(out, 'index.json'))) {
		throw new Error(`--out ${out} is not empty and is not a site of this build (it has no index.json of ours): it would be emptied; name a folder that is new or empty`);
	}
	fs.rmSync(out, { recursive: true, force: true });
}

function isSite(index: string): boolean {
	try {
		const read: unknown = JSON.parse(fs.readFileSync(index, 'utf8'));
		return typeof read === 'object' && read !== null && 'version' in read && read.version === 1 && 'groups' in read && 'picks' in read && 'moved' in read;
	} catch {
		return false;
	}
}
