// One author, start to end: where the shaders are, which of them the README lists, what each is
// held against, and what comes out. An author whose commit is the one built before, by the same
// checks and the same loader, costs one question to the host; a shader whose files are the ones built
// before, and say the same to the loader, costs no drawing; a shader that is refused keeps its last good
// version; one that is renamed keeps its past.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Day, Entry, Library, Standing, Subject } from '../format/site.ts';
import { codeAddress, resolveAddress, type Author, type BranchList, type Place } from './authors.ts';
import { candidatesOf, describeErrors, prepare, type Candidate, type Checkout, type PreparedShader } from './candidates.ts';
import { CHECKS } from './checks.ts';
import type { Chrome } from './chrome.ts';
import { draw, runFile, type Drawing, type Undrawn } from './draw.ts';
import { dropGit, fetchRepository, remoteHead, renames } from './fetch.ts';
import { droppedProblem, librariesOf, nextOf, olderVersions, prepareLibrary, type ListedLibrary, type PreparedLibrary } from './libraries.ts';
import type { Loader } from './loader.ts';
import { loadShader } from './project.ts';
import { HEAD } from './readme.ts';
import { Sandbox } from './sandbox.ts';
import { filesOf, filesOfLibrary, type Previous, type Site } from './site.ts';
import { HEADINGS, subjectOf } from './subjects.ts';
import { firstLine, messageOf } from './text.ts';
import type { AuthorRecord, LibraryRecord, ShaderRecord, Versions } from './versions.ts';
import { makeZip } from './zip.ts';

const MOST_SHADERS = 200;
const MOST_LIBRARIES = 50;
/** Shaders and libraries of one author that do not finish, before the rest of them is not tried. */
const MOST_HANGS = 3;
const TOO_MANY_HANGS = 'three shaders or libraries of this author did not finish, so the rest is not tried in this run; make those finish and it is looked at again';
/** How long one author's shaders are read and drawn and its libraries checked in a run; the rest waits, as with --at-most. */
const MOST_MINUTES = 10;

/** What the build of every author works with. */
export interface Workshop {
	versions: Versions;
	previous: Previous;
	site: Site;
	chrome: Chrome;
	loader: Loader;
	/** Where the clones go. */
	work: string;
	today: Day;
	branches?: BranchList;
	/** How many shaders may still be drawn in this run. */
	budget: number;
	/** The ids that stay away (hidden.md): not drawn, not listed. */
	hidden: ReadonlySet<string>;
	tally: Tally;
	log(message: string): void;
	/** Something is wrong with an author's line or repository. */
	problem(author: string, why: string): void;
	refuse(id: string, why: string): void;
	/** The time was up before anybody looked at it. */
	wait(id: string): void;
	/** A clock in ms. */
	now(): number;
	/** When the run's time for drawing is up, on that clock. */
	until: number;
	/** The commit an author is built at. */
	seen(author: string, commit: string): void;
	/** A .frag that nothing names. */
	unlisted(author: string, file: string): void;
	/** A shader is in no folder of Explore. */
	note(author: string, why: string): void;
	/** A part of a shader's explanation is not in its ZIP. */
	leftOut(author: string, why: string): void;
	/** Older versions of a library that are not kept any longer, and why. */
	forgot(id: string, why: string): void;
	/** A library that is listed without a picture, and why. */
	bare(author: string, id: string, why: string): void;
	/** A shader is shown with its author's picture. */
	ownPicture(author: string, why: string): void;
}

/** How many shaders were drawn and taken over, and how many shaders and libraries are left for the next run. */
export interface Tally {
	drawn: number;
	reused: number;
	deferred: number;
}

export interface AuthorResult {
	/** `same`: nothing to do. `failed` and `gone`: what there was stays. */
	status: 'built' | 'same' | 'failed' | 'gone';
	entries: Entry[];
	libraries: Library[];
}

/**
 * Build one author. Its result is worked out completely first; only then are its records, moves and entries
 * written, together. What fails on the way, even by a fault nobody foresaw, leaves versions as they were
 * (see keepOld).
 */
export async function buildAuthor(author: Author, shop: Workshop): Promise<AuthorResult> {
	const { name, address } = author;
	const { versions } = shop;
	const record = Object.hasOwn(versions.authors, name) ? versions.authors[name] : undefined;
	const isMoved = record !== undefined && record.address !== address;
	if (record) record.address = address;
	else versions.authors[name] = { address, commit: null, checks: null };   // listed, nothing built yet

	const place = resolveAddress(address, shop.branches);
	if ('error' in place) return keepOld(author, shop, 'failed', `the address is refused: ${place.error}`);
	let head: string;
	try {
		head = remoteHead(place.clone, place.branch);
	} catch (thrown) {
		return keepOld(author, shop, 'gone', `the repository cannot be reached (${firstLine(messageOf(thrown))})`);
	}

	if (!isMoved && record?.commit === head && record.checks === CHECKS && record.loader === shop.loader.version) {
		const entries = ownEntries(author, shop);
		const ids = idsOf(name, versions).filter(id => !shop.hidden.has(id));
		// Records from before there were subjects do not know their heading: the README is read once more (nothing is drawn again).
		const isPublished = entries.length > 0 || shop.previous.libraries(name).some(({ id }) => !shop.hidden.has(id));
		if (isPublished && entries.length === ids.length && ids.every(id => versions.shaders[id]?.subject !== undefined) && hasItsLibraries(name, head, shop)) {
			adoptAll(entries, shop);
			shop.tally.reused += entries.length;
			shop.seen(name, head);
			shop.log(`${name}: commit ${head.slice(0, 8)} is the one built before: taken over, ${entries.length} shaders`);
			return { status: 'same', entries, libraries: oldLibraries(author, shop) };
		}
	}

	const dir = path.join(shop.work, name);
	fs.rmSync(dir, { recursive: true, force: true });
	let commit: string;
	try {
		commit = fetchRepository(place.clone, place.branch, dir);
	} catch (thrown) {
		return keepOld(author, shop, 'gone', `the repository cannot be cloned (${messageOf(thrown)})`);
	}
	shop.seen(name, commit);
	try {
		const source = readSource(name, place, dir, commit);
		if ('problem' in source) return keepOld(author, shop, 'failed', source.problem);
		const built = await new AuthorBuild(author, commit, dir, source, shop).run();
		if (!built) return keepOld(author, shop, 'failed', 'nothing in its README is accepted');
		return { status: 'built', ...built };
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

/**
 * The author could not be built (or not this time): what the previous site has of them stays, with
 * its records, and the sentence goes to the log and to the problems of the run.
 */
export function keepOld(author: Author, shop: Workshop, status: 'failed' | 'gone', why: string): AuthorResult {
	const entries = ownEntries(author, shop);
	shop.problem(author.name, why);
	const kept = entries.length ? `; keeping its ${entries.length} shaders as they were` : '';
	shop.log(`${author.name}: ${why}${kept}`);
	adoptAll(entries, shop);
	return { status, entries, libraries: oldLibraries(author, shop) };
}

/** The entries the previous site has of an author that still have a record and all their files. */
function ownEntries({ name }: Author, { versions, previous, hidden }: Workshop): Entry[] {
	return previous.entries(name).filter(entry => versions.shaders[entry.id]?.author === name && !hidden.has(entry.id) && previous.isComplete(entry));
}

/** The libraries the previous site has of an author, taken over. */
function oldLibraries({ name }: Author, { previous, hidden, site }: Workshop): Library[] {
	const libraries = previous.libraries(name).filter(({ id }) => !hidden.has(id));
	for (const library of libraries) site.adopt(filesOfLibrary(library));
	return libraries;
}

/** Whether the previous site has every library that was listed at the commit: one that waits for another, or was hidden, is looked at again. */
function hasItsLibraries(author: string, commit: string, { versions, previous, hidden }: Workshop): boolean {
	const had = new Set(previous.libraries(author).map(({ id }) => id));
	return Object.entries(versions.libraries).every(([id, record]) => record.author !== author || record.commit !== commit || had.has(id) || hidden.has(id));
}

function adoptAll(entries: Entry[], { site }: Workshop): void {
	for (const entry of entries) site.adopt(filesOf(entry));
}

/** The ids that have a record of this author. */
function idsOf(author: string, { shaders }: Versions): string[] {
	return Object.entries(shaders).filter(([, record]) => record.author === author).map(([id]) => id);
}

/** An author's folder, read: where it is, and the shaders its README lists. */
interface Source extends Checkout {
	candidates: Candidate[];
	libraries: ListedLibrary[];
}

function readSource(author: string, place: Place, dir: string, commit: string): Source | { problem: string } {
	const repository = new Sandbox(dir);
	let folder: Sandbox;
	try {
		if (place.folder && repository.kind(place.folder) !== 'folder') return { problem: `the folder "${place.folder}" is not in the repository at commit ${commit.slice(0, 8)}` };
		folder = new Sandbox(repository.abs(place.folder));
	} catch (thrown) {
		return { problem: messageOf(thrown) };
	}
	const readmes = folder.list('').filter(name => /^readme\.md$/i.test(name));
	const readme = readmes.includes('README.md') ? 'README.md' : readmes[0];
	if (!readme) return { problem: 'there is no README.md in the folder, and only a README lists shaders' };
	let text: string;
	try {
		text = new TextDecoder('utf-8').decode(folder.bytes(readme, HEAD));
	} catch (thrown) {
		return { problem: `README.md cannot be read: ${messageOf(thrown)}` };
	}
	const candidates = candidatesOf(author, folder, text);
	const libraries = librariesOf(author, folder, text);
	if (!candidates.length && !libraries.length) return { problem: 'its README.md lists no shader and no library: a list line "- [Name](Shader.frag) One sentence" whose link leads to a .frag or to a folder with a main.frag, or one under "Libraries" that leads to a folder' };
	if (candidates.length > MOST_SHADERS) return { problem: `its README lists ${candidates.length} shaders; at most ${MOST_SHADERS} are taken from one author` };
	return { repository, folder, candidates, libraries, fromTop: rel => place.folder ? `${place.folder}/${rel}` : rel };
}

/** What an id had before this build. */
interface Past {
	/** The id it was built under: another one when the shader was renamed. */
	id: string;
	record: ShaderRecord | undefined;
	entry: Entry | undefined;
}

/** The shaders of one author at one commit. Nothing of versions is touched before everything is worked out (apply). */
class AuthorBuild {
	private readonly author: Author;
	private readonly commit: string;
	private readonly dir: string;
	private readonly source: Source;
	private readonly shop: Workshop;

	/** The place in the README of every id it lists. */
	private readonly position: Map<string, number>;
	private readonly previousEntries: Map<string, Entry>;
	/** New id to old id, of the shaders that were moved or renamed. */
	private renamed = new Map<string, string>();

	private readonly refused: { id: string; why: string }[] = [];
	private readonly placed: { at: number; entry: Entry }[] = [];
	private readonly records = new Map<string, ShaderRecord>();
	private readonly libraries: Library[] = [];
	private readonly libraryRecords = new Map<string, LibraryRecord>();
	/** Ids whose last good version stays. */
	private readonly kept = new Set<string>();
	/** The ids under a heading that is none of the subjects, by heading. */
	private readonly unplaced = new Map<string | null, string[]>();
	private isComplete = true;
	/** The time was up before every shader was read. */
	private isPartlyRead = false;
	/** How many shaders stay away. */
	private withheld = 0;
	private hangs = 0;
	/** The files git says were moved since a commit. */
	private readonly moves = new Map<string, Map<string, string>>();
	/** When reading, drawing and checking for this author is over. */
	private readonly until: number;

	constructor(author: Author, commit: string, dir: string, source: Source, shop: Workshop) {
		this.author = author;
		this.commit = commit;
		this.dir = dir;
		this.source = source;
		this.shop = shop;
		this.position = new Map(source.candidates.map((candidate, index) => [candidate.id, index]));
		this.previousEntries = new Map(shop.previous.entries(author.name).map(entry => [entry.id, entry]));
		this.until = Math.min(shop.until, shop.now() + MOST_MINUTES * 60_000);
	}

	/** The entries, in the order of the README; null when nothing is accepted. */
	async run(): Promise<Pick<AuthorResult, 'entries' | 'libraries'> | null> {
		const shaders = await this.prepareAll();
		if (!this.isPartlyRead) this.findUnlisted(shaders);
		this.renamed = this.findRenamed(shaders);
		for (const id of this.unreadIds()) this.keep(id, Infinity);
		for (const shader of shaders) await this.settle(shader);
		// After the shaders: those that are drawn are not drawn again, so the next run has more time for the libraries. Refused ones are.
		await this.takeLibraries();
		dropGit(this.dir);
		for (const [heading, ids] of this.unplaced) {
			this.shop.note(this.author.name, `${ids.join(', ')} ${ids.length === 1 ? 'is' : 'are'} in no folder of Explore: ${heading === null ? 'they stand under no heading' : `the heading "${heading}" is none of`} ${HEADINGS} (case and "&" or "and" do not matter)`);
		}
		for (const { id, why } of this.refused) {
			if (!this.kept.has(id)) this.keep(id, this.positionOf(id));
			this.shop.refuse(id, why);
			if (this.kept.has(id)) this.say(`${id} is refused now and keeps its last good version`);
		}
		const entries = this.placed.sort((a, b) => a.at - b.at).map(({ entry }) => entry);
		if (!entries.length && !this.libraries.length && this.isComplete && !this.withheld) return null;
		this.apply();
		return { entries, libraries: this.libraries };
	}

	private say(message: string): void {
		this.shop.log(`${this.author.name}: ${message}`);
	}

	private positionOf(id: string): number {
		return this.position.get(id) ?? Infinity;
	}

	/** What needs no drawing. */
	private async prepareAll(): Promise<PreparedShader[]> {
		const taken = new Map<string, string>();
		const shaders: PreparedShader[] = [];
		for (const candidate of this.source.candidates) {
			if (this.hangs >= MOST_HANGS) {
				this.refused.push({ id: candidate.id, why: `not read: ${TOO_MANY_HANGS}` });
				continue;
			}
			if (this.isOver) {
				this.isPartlyRead = true;
				this.wait(candidate.id);
				this.keep(candidate.id, this.positionOf(candidate.id));
				continue;
			}
			const prepared = await prepare(candidate, this.source, taken, this.shop.loader);
			if ('refused' in prepared) {
				this.refused.push({ id: candidate.id, why: prepared.refused });
				if (prepared.hung) this.hangs++;
			} else {
				shaders.push(prepared);
				for (const why of prepared.left) this.shop.leftOut(this.author.name, `${candidate.id}: ${why}`);
				for (const { file, line, message } of prepared.load.warnings) this.shop.note(this.author.name, `${candidate.id}: ${file}:${line}: ${message}`);
			}
		}
		return shaders;
	}

	/** No longer listed, but one of the shaders that were not read may be it under a new name. */
	private unreadIds(): string[] {
		const found = new Set(this.renamed.values());
		return this.isPartlyRead ? this.unlistedIds().filter(id => !found.has(id)) : [];
	}

	/** What nobody looked at waits for the next run, and what is published of it stays. */
	private wait(id: string): void {
		this.shop.wait(id);
		this.isComplete = false;
		this.say(`${id} was not looked at: the time for one author or for the run is up; it keeps what is published and waits for the next run`);
	}

	/** A shader at the top of the folder that its README does not name, and that no listed shader reads. */
	private findUnlisted(shaders: PreparedShader[]): void {
		const { folder, candidates } = this.source;
		const named = new Set(candidates.map(candidate => candidate.rel));
		const read = new Set(shaders.flatMap(shader => [...shader.files.keys()]));
		for (const name of folder.list('')) {
			const isOne = /\.frag$/i.test(name) && !named.has(name) && !read.has(name);
			if (isOne) this.shop.unlisted(this.author.name, name);
		}
	}

	/**
	 * A shader that was listed and is gone, and one that is new, may be one that was moved or renamed:
	 * git says so (`git diff -M` between the commit it was built at and this one, on the file that runs).
	 */
	private findRenamed(shaders: PreparedShader[]): Map<string, string> {
		const { versions } = this.shop;
		const renamed = new Map<string, string>();
		const isNew = ({ candidate }: PreparedShader): boolean => !versions.shaders[candidate.id] && !renamed.has(candidate.id);
		for (const id of this.unlistedIds()) {
			const record = versions.shaders[id];
			if (!record?.file || record.commit === this.commit || !shaders.some(isNew)) continue;
			const file = this.movesSince(record.commit).get(record.file);
			const shader = shaders.find(one => isNew(one) && this.source.fromTop(one.candidate.rel) === file);
			if (shader) renamed.set(shader.candidate.id, id);
		}
		return renamed;
	}

	private movesSince(commit: string): Map<string, string> {
		const moves = this.moves.get(commit) ?? renames(this.dir, commit);
		this.moves.set(commit, moves);
		return moves;
	}

	private get isOver(): boolean {
		return this.shop.now() >= this.until;
	}

	private async takeLibraries(): Promise<void> {
		const { shop, source } = this;
		const taken = new Set([...this.position.keys()].map(id => id.toLowerCase()));
		const old = new Map(shop.previous.libraries(this.author.name).map(library => [library.id, library]));
		for (const { id } of source.libraries.slice(MOST_LIBRARIES)) {
			shop.refuse(id, `the README lists ${source.libraries.length} libraries, and at most ${MOST_LIBRARIES} are taken from one author, the first ones: take some off the list, or put several into one folder`);
		}
		let isCut = false;
		for (const listed of source.libraries.slice(0, MOST_LIBRARIES)) {
			const { id } = listed;
			if (this.hangs >= MOST_HANGS) {
				shop.refuse(id, `not checked: ${TOO_MANY_HANGS}`);
				isCut = true;
				continue;
			}
			const key = id.toLowerCase();
			const prepared = taken.has(key) ? { refused: 'a shader or a library before it has the same id; ids differ by more than case' } : await prepareLibrary(listed, source, shop.loader, shop.versions.libraries[id], () => this.isOver);
			if ('late' in prepared) {
				this.wait(id);
				isCut = true;
				continue;
			}
			taken.add(key);
			const before = old.get(id);
			if ('refused' in prepared) {
				if (prepared.hung) this.hangs++;
				shop.refuse(id, prepared.refused);
				if (before && !shop.hidden.has(id)) this.libraries.push(this.adopted(before));
				continue;
			}
			const pastId = shop.versions.libraries[id] ? id : this.renamedLibrary(listed) ?? id;
			const past = shop.versions.libraries[pastId];
			const folder = source.fromTop(listed.name);
			this.libraryRecords.set(id, { author: this.author.name, commit: this.commit, folder, contents: prepared.contents, bytes: prepared.bytes, ...prepared.namesItself && { namesItself: true as const }, checks: CHECKS, loader: shop.loader.version, ...nextOf(past, prepared.contents, shop.today) });
			if (pastId !== id) this.renamed.set(id, pastId);
			if (shop.hidden.has(id) || shop.hidden.has(pastId)) continue;
			const unchanged = before !== undefined && past?.contents === prepared.contents && past.checks === CHECKS;
			const library = unchanged ? this.adopted(before, listed.line) : this.libraryOf(prepared, this.libraryRecords.get(id) as LibraryRecord);
			const now = unchanged && before.demo ? library : { ...library, ...await this.demoOf(prepared, library) };
			this.libraries.push(this.withOlder(now, old.get(pastId)));
		}
		if (!isCut) return;
		// Not all was looked at: what is published stays, also what may only have a new name.
		const known = new Set([...this.libraries.map(({ id }) => id), ...this.renamed.values()]);
		for (const [id, library] of old) if (!known.has(id) && !shop.hidden.has(id)) this.libraries.push(this.adopted(library));
	}

	/**
	 * The demo of a library, its main.frag, loaded as the app opens it (with the library's folder as the project),
	 * drawn and checked as a shader is: its pictures, or nothing, and then its author reads why.
	 */
	private async demoOf({ listed, files }: PreparedLibrary, { id, name, zip }: Library): Promise<Pick<Library, 'demo' | 'picture' | 'square'>> {
		const { shop } = this;
		const none = (why: string): object => {
			shop.bare(this.author.name, id, why);
			return {};
		};
		if (!files.has('main.frag')) return none('it has no main.frag: put a shader into its folder that shows what it does, then it gets a picture and the app runs it before somebody adds the library');
		if (this.hangs >= MOST_HANGS) return none(`its demo was not drawn: ${TOO_MANY_HANGS}`);
		if (shop.budget <= 0 || this.isOver) {
			shop.tally.deferred++;
			this.isComplete = false;
			return {};
		}
		const load = await loadShader(shop.loader, new Sandbox(this.source.folder.abs(listed.name)), 'main.frag');
		if (load.errors) {
			if (load.hung) this.hangs++;
			return none(`its demo: ${describeErrors(load, 'main.frag')}`);
		}
		shop.budget--;
		// Its file of runs/ is pointed to by nothing, so it is pruned with the rest.
		const drawing = await draw({ load }, `lib-${slug(id)}-${zip.sha256.slice(0, 8)}`, shop.chrome, shop.site);
		if ('unfinished' in drawing) {
			this.isComplete = false;
			this.say(`the demo of ${id} could not be drawn (${drawing.unfinished}); it is tried again in the next run`);
			return {};
		}
		if ('refused' in drawing) {
			if (drawing.hung) this.hangs++;
			return none(`its demo main.frag ${drawing.refused}`);
		}
		return { demo: `${name}/main.frag`, picture: drawing.picture, square: drawing.square };
	}

	private adopted(library: Library, line = library.line): Library {
		this.shop.site.adopt(filesOfLibrary(library));
		return { ...library, line };
	}

	/** The library with the ZIPs of its older versions, which the previous site had under its id of then. */
	private withOlder({ versions: _, ...library }: Library, before: Library | undefined): Library {
		const { versions, dropped } = olderVersions(before, library.version);
		if (dropped.length) this.shop.forgot(library.id, droppedProblem(dropped));
		if (!Object.keys(versions).length) return library;
		this.shop.site.adopt(Object.values(versions).map(({ url }) => url));
		return { ...library, versions };
	}

	/** The id of a library that is no longer listed, and one of whose files git finds in the folder of this one. */
	private renamedLibrary({ name }: ListedLibrary): string | undefined {
		const { versions } = this.shop;
		const listed = new Set(this.source.libraries.map(({ id }) => id));
		const to = `${this.source.fromTop(name)}/`;
		return Object.entries(versions.libraries).find(([id, record]) => record.author === this.author.name && !listed.has(id) && !versions.moved[id] && ![...this.renamed.values()].includes(id) &&
			[...this.movesSince(record.commit)].some(([from, now]) => from.startsWith(`${record.folder}/`) && now.startsWith(to)))?.[0];
	}

	private libraryOf({ listed, licence, files, libraries }: PreparedLibrary, { version, since, changed }: LibraryRecord): Library {
		const { site } = this.shop;
		const { id, name, line } = listed;
		const zip = makeZip(new Map([...files].map(([rel, bytes]) => [`${name.normalize('NFC')}/${rel}`, bytes])), since);
		const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
		const url = `zips/${slug(id)}-${sha256.slice(0, 8)}.zip`;
		site.write(url, zip);
		const licenceText = `licences/${licence.sha256.slice(0, 12)}.txt`;
		site.write(licenceText, licence.text);
		const { name: author, address: repository } = this.author;
		return { id, name: name.normalize('NFC'), line, author, repository, commit: this.commit, licence: licence.spdx, licenceText, version, zip: { url, bytes: zip.length, sha256 }, libraries, since, changed };
	}

	private unlistedIds(): string[] {
		return idsOf(this.author.name, this.shop.versions).filter(id => !this.position.has(id));
	}

	/** Take a shader over, draw it, keep it as it was, or refuse it. */
	private async settle(shader: PreparedShader): Promise<void> {
		const { id } = shader.candidate;
		const past = this.pastOf(id);
		if (this.shop.hidden.has(id) || this.shop.hidden.has(past.id)) {
			// Not drawn, not listed; what hangs on it stays, under the id it has now.
			this.withheld++;
			if (past.record) this.records.set(id, past.record);
			return;
		}
		const zip = makeZip(shader.files, past.record?.since ?? this.shop.today);
		const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
		const file = `${slug(id)}-${sha256.slice(0, 8)}`;
		const drawing = this.drawingOf(shader, past, sha256) ?? await this.draw(shader, file);
		if (!drawing || 'refused' in drawing || 'unfinished' in drawing) {
			if (drawing && 'refused' in drawing) this.refused.push({ id, why: drawing.refused });
			else this.isComplete = false;
			if (drawing && 'unfinished' in drawing) this.say(`${id} could not be drawn (${drawing.unfinished}); it keeps its last good version and is tried again in the next run`);
			this.keep(past.id, this.positionOf(id));
			return;
		}
		const standing = this.standingOf(past.record, sha256);
		const subject = this.subjectOf(shader.candidate, drawing);
		this.records.set(id, this.recordOf(shader, sha256, drawing, standing, subject, past.record?.folder));
		this.placed.push({ at: this.positionOf(id), entry: this.entryOf(shader, file, zip, sha256, drawing, standing, subject) });
		if (past.id !== id) this.say(`${past.id} is now ${id}: its past goes with it`);
	}

	private pastOf(id: string): Past {
		const pastId = this.renamed.get(id) ?? id;
		return { id: pastId, record: this.shop.versions.shaders[pastId], entry: this.previousEntries.get(pastId) };
	}

	/** What was drawn before, when it was drawn from the same files by the same checks, and the loader still says the same of them. */
	private drawingOf({ load }: PreparedShader, { record, entry }: Past, sha256: string): Drawing | null {
		if (!record || record.sha256 !== sha256 || record.checks !== CHECKS || typeof record.calm !== 'boolean') return null;
		if (!entry?.run || !this.shop.previous.isComplete(entry) || !this.shop.previous.holds(entry.run, runFile(load.job))) return null;
		const { passes, picture, square, run } = entry;
		this.shop.site.adopt([picture, square, run]);
		this.shop.tally.reused++;
		return { groups: entry.groups.filter(group => group !== 'wallpaper'), calm: record.calm, passes, picture, square, run };
	}

	/** Draw a shader if this run may still draw; null when it has to wait for the next. */
	private async draw(shader: PreparedShader, file: string): Promise<Drawing | Undrawn | null> {
		const { shop } = this;
		if (this.hangs >= MOST_HANGS) {
			return { refused: `not drawn: ${TOO_MANY_HANGS}`, hung: false };
		}
		if (shop.budget <= 0 || this.isOver) {
			shop.tally.deferred++;
			return null;
		}
		shop.budget--;
		shop.tally.drawn++;
		const drawing = await draw(shader, file, shop.chrome, shop.site);
		if ('own' in drawing && drawing.own) shop.ownPicture(this.author.name, `${shader.candidate.id}: the build could not draw it in time, so its pictures are made from ${drawing.own}`);
		if ('hung' in drawing && drawing.hung) this.hangs++;
		return drawing;
	}

	/** Keep the last good version of an id, if there is one, at a place in the list. */
	private keep(id: string, at: number): void {
		const { versions, previous, site, hidden } = this.shop;
		const entry = this.previousEntries.get(id);
		if (!entry || hidden.has(id) || !versions.shaders[id] || !previous.isComplete(entry)) return;
		site.adopt(filesOf(entry));
		this.kept.add(id);
		this.placed.push({ at, entry });
	}

	private standingOf(past: ShaderRecord | undefined, sha256: string): Standing {
		const { today } = this.shop;
		if (!past) return { since: today, changed: today, likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null };
		const { since, changed, likes, dislikes, comments, opens, talk } = past;
		return { since, changed: past.sha256 === sha256 ? changed : today, likes, dislikes, comments, opens, talk };
	}

	/** The folder of Explore its heading names; under "Wallpapers" only where the wallpaper rule agrees. The author is told why it is none. */
	private subjectOf({ id, heading }: Candidate, { calm }: Drawing): Subject | null {
		const subject = subjectOf(heading);
		if (subject === 'wallpapers' && !calm) {
			this.shop.note(this.author.name, `${id} stands under "${heading}", but it cannot be a wallpaper (it listens or looks through the camera), so it is in no folder of Explore`);
			return null;
		}
		if (!subject) this.unplaced.set(heading, [...this.unplaced.get(heading) ?? [], id]);
		return subject;
	}

	private recordOf({ candidate }: PreparedShader, sha256: string, { calm }: Drawing, standing: Standing, subject: Subject | null, folder: string | undefined): ShaderRecord {
		return { author: this.author.name, commit: this.commit, checks: CHECKS, sha256, file: this.source.fromTop(candidate.rel), calm, subject, folder, ...standing };
	}

	/** The entry, as every list shows it, with the ZIP and the licence text it points to. */
	private entryOf({ candidate, name, line, licence, tags }: PreparedShader, file: string, zip: Buffer, sha256: string, drawing: Drawing, standing: Standing, subject: Subject | null): Entry {
		const { site } = this.shop;
		const url = `zips/${file}.zip`;
		site.write(url, zip);
		const licenceText = `licences/${licence.sha256.slice(0, 12)}.txt`;
		site.write(licenceText, licence.text);
		// The author says what is a wallpaper, by the heading it stands under; the code only checks it.
		const isWallpaper = /wallpaper/i.test(candidate.heading ?? '') && drawing.calm;
		const { groups, passes, picture, square, run } = drawing;
		return {
			id: candidate.id,
			name,
			line,
			author: this.author.name,
			repository: this.author.address,
			commit: this.commit,
			code: codeAddress(this.author.address, this.commit, this.source.fromTop(candidate.rel)),
			entry: candidate.rel,
			licence: licence.spdx,
			licenceText,
			groups: isWallpaper ? [...groups, 'wallpaper'] : groups,
			tags,
			subject,
			folder: '',
			passes,
			picture,
			square,
			run,
			zip: { url, bytes: zip.length, sha256 },
			...standing,
		};
	}

	/** Write what the build found: records dropped and set, moves, the author's own record. All in one go. */
	private apply(): void {
		const { versions } = this.shop;
		// What is no longer listed goes, with its record, unless its last good version is what stays.
		const unread = new Set(this.unreadIds());
		for (const id of this.unlistedIds()) if (!this.kept.has(id) && !unread.has(id)) delete versions.shaders[id];
		for (const [id, record] of this.records) versions.shaders[id] = record;
		for (const [id, record] of this.libraryRecords) versions.libraries[id] = record;
		for (const id of [...this.records.keys(), ...this.libraryRecords.keys()]) {
			const from = this.renamed.get(id);
			if (from) recordMove(versions.moved, from, id);
		}
		const { address } = this.author;
		const built: AuthorRecord = this.isComplete ? { address, commit: this.commit, checks: CHECKS, loader: this.shop.loader.version } : { address, commit: null, checks: null };
		versions.authors[this.author.name] = built;
	}
}

/** Where old goes to new: what pointed at old now points at new, and new is no longer moved from. */
function recordMove(moved: Versions['moved'], from: string, to: string): void {
	for (const [id, target] of Object.entries(moved)) if (target === from) moved[id] = to;
	moved[from] = to;
	delete moved[to];
}

/** An id as a file name. */
function slug(id: string): string {
	const plain = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	return plain.slice(0, 60) || 'shader';
}
