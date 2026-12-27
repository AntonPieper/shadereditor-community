// The libraries an author lists: folders of code that others include, under the heading "Libraries" of the README.
// Nothing is drawn. Each has a number that goes up when its files change, and a ZIP that is the whole folder
// (FORMAT.md, Libraries).
import crypto from 'node:crypto';
import type { Library } from '../format/site.ts';
import type { Checkout } from './candidates.ts';
import { CHECKS } from './checks.ts';
import { findLicence, findNotices, type Licence } from './licence.ts';
import type { FileAnswer, Loader } from './loader.ts';
import { nameProblem } from './names.ts';
import { SHADER_BYTES } from './project.ts';
import { sections } from './readme.ts';
import type { Sandbox } from './sandbox.ts';
import { messageOf, textProblem, tidy } from './text.ts';
import { sorted, type LibraryRecord, type Versions } from './versions.ts';
import { namesProblem } from './zip.ts';

/** The most files of a ZIP that the app opens. */
const MOST_FILES = 200;
const MOST_LINE = 140;
/** What the app adds at once: a library with all it needs, unpacked. */
const MOST_TOGETHER = 50;
const MOST_BYTES = 16 << 20;
/** How large the ZIPs of the older versions of one library are together, at most, so that the site does not grow without end. */
const MOST_OLDER_BYTES = 8 << 20;
/** Whose libraries the app brings itself, and so never asks the site for. */
const BUNDLED = 'shadereditor';
const MANIFEST = 'shader-project.json';
/** What a manifest says of a published library: its id, and the version it was taken in. */
const PUBLISHED = /^([^/@\s]+\/[^/@\s]+)@[1-9]\d{0,8}$/;

export const isLibraries = (heading: string | null): boolean => heading?.trim().toLowerCase() === 'libraries';

/** A folder that the README lists as a library. */
export interface ListedLibrary {
	id: string;
	/** The folder, which is its name. */
	name: string;
	line: string;
}

export function librariesOf(author: string, folder: Sandbox, text: string): ListedLibrary[] {
	return sections(text, new Set(folder.list(''))).filter(({ heading }) => isLibraries(heading))
		.flatMap(({ entries }) => entries.map(({ entry, line }) => ({ id: `${author}/${entry.normalize('NFC')}`, name: entry, line: tidy(line ?? '') })));
}

/** A library with nothing against it. */
export interface PreparedLibrary {
	listed: ListedLibrary;
	licence: Licence;
	/** The whole folder but for its `lib/`, by path in it. */
	files: Map<string, Buffer>;
	/** What its manifest says of the libraries it needs. */
	libraries: Record<string, string>;
	/** The SHA-256 of its files and their paths: what a new version differs in. */
	contents: string;
	/** How large its files are together. */
	bytes: number;
	/** The app could not add it under another name: its files include each other by this one. */
	namesItself: boolean;
}

/** `hung`: the loader did not get to the end of it. */
export interface RefusedLibrary {
	refused: string;
	hung?: boolean;
}

/** The time was up before all of it was looked at. */
class Late extends Error { }

/**
 * `past` is its record: the same files are not asked about again, unless the checks or the loader changed.
 * `isOver` says when no more questions may be asked about it: then it is `late`, neither good nor refused.
 */
export async function prepareLibrary(listed: ListedLibrary, { repository, folder, fromTop }: Checkout, loader: Loader, past: LibraryRecord | undefined, isOver: () => boolean): Promise<PreparedLibrary | RefusedLibrary | { late: true }> {
	const { id, name, line } = listed;
	const problem = (id.toLowerCase().startsWith(`${BUNDLED}/`) ? `the app keeps the author name "${BUNDLED}" for the libraries it brings itself, and would never fetch this one; be listed under another name to publish libraries` : null)
		?? nameProblem(name)
		?? textProblem(name, 'its name', 100)
		// The app writes "author/name@version" and #include <name/file.glsl>.
		?? (/[@\s]/.test(name) ? 'its name has a blank or an "@", which a manifest cannot say' : null)
		?? (line ? textProblem(line, 'its sentence (the text after the link)', MOST_LINE) : null);
	if (problem) return { refused: problem };
	try {
		if (folder.kind(name) !== 'folder') return { refused: 'a library is a folder' };
		const files = new Map<string, Buffer>();
		collect(folder, name, '', files, { bytes: 0 });
		const licence = findLicence(repository, fromTop(`${name}/${MANIFEST}`));
		if ('problem' in licence) return { refused: `no licence: ${licence.problem}` };
		if (licence.folder !== fromTop(name)) {
			const notices = findNotices(repository, licence);
			if ('problem' in notices) return { refused: notices.problem };
			for (const [notice, bytes] of [['LICENSE', Buffer.from(licence.text)] as const, ...notices]) if (!files.has(notice)) files.set(notice, bytes);
		}
		if (files.size > MOST_FILES) return { refused: `it has more than ${MOST_FILES} files, and the app opens no ZIP with more` };
		const unzippable = namesProblem([...files.keys()].map(rel => `${name}/${rel}`));
		if (unzippable) return { refused: `its ZIP could not be opened by the app: ${unzippable}` };
		const libraries = librariesIn(files.get(MANIFEST));
		if (typeof libraries === 'string') return { refused: `${MANIFEST}: ${libraries}` };
		const prepared = { listed, licence, files, libraries, contents: contentsOf(files), bytes: [...files.values()].reduce((sum, { length }) => sum + length, 0) };
		if (past?.contents === prepared.contents && past.checks === CHECKS && past.loader === loader.version) return { ...prepared, namesItself: past.namesItself === true };
		const inTime = (): Loader => {
			if (isOver()) throw new Late();
			return loader;
		};
		const wrong = await problemOf(listed, files, libraries, folder, inTime);
		if (wrong) return wrong;
		const renamed = await addingProblem(`${name.normalize('NFC')}-`, files, libraries, inTime);
		if (renamed?.hung) return renamed;
		return { ...prepared, namesItself: renamed !== null };
	} catch (thrown) {
		if (thrown instanceof Late) return { late: true };
		return { refused: messageOf(thrown) };
	}
}

/** The files of a folder and those below it; no dot names, and no `lib/` at the top, whose libraries are published themselves. */
function collect(folder: Sandbox, dir: string, at: string, files: Map<string, Buffer>, total: { bytes: number }): void {
	for (const name of folder.list(`${dir}${at && `/${at}`}`)) {
		const rel = at ? `${at}/${name}` : name;
		if (name.startsWith('.') || rel === 'lib') continue;
		if (folder.kind(`${dir}/${rel}`) === 'folder') {
			collect(folder, dir, rel, files, total);
			continue;
		}
		total.bytes += folder.size(`${dir}/${rel}`);
		if (total.bytes > SHADER_BYTES) throw new Error(`its files together are larger than ${SHADER_BYTES >> 20} MiB`);
		if (files.size > MOST_FILES) return;
		files.set(rel, folder.bytes(`${dir}/${rel}`));
	}
}

/** The libraries a manifest names, or what is wrong with it. */
function librariesIn(manifest: Buffer | undefined): Record<string, string> | string {
	if (!manifest) return {};
	let read: unknown;
	try {
		read = JSON.parse(manifest.toString('utf8'));
	} catch (thrown) {
		return messageOf(thrown);
	}
	const libraries = (read as { libraries?: unknown } | null)?.libraries ?? {};
	if (typeof libraries !== 'object' || Array.isArray(libraries)) return '"libraries" is not an object';
	for (const [key, value] of Object.entries(libraries)) {
		if (typeof value !== 'string' || !PUBLISHED.test(value)) return `it needs "${key}" from ${JSON.stringify(value)}; others can only fetch a published library, "author/name@version", whose version is a number of at most nine digits`;
	}
	return sorted(Object.fromEntries(Object.entries(libraries).map(([key, value]) => [key.normalize('NFC'), value as string])));
}

/** What the app's loader says of its files, each included into a shader that has nothing else, and then the app of adding all of it; null when nothing. */
async function problemOf({ name }: ListedLibrary, files: Map<string, Buffer>, libraries: Record<string, string>, folder: Sandbox, inTime: () => Loader): Promise<RefusedLibrary | null> {
	const code = [...files.keys()].filter(rel => rel.endsWith('.glsl'));
	if (!code.some(rel => !rel.includes('/'))) return { refused: `it has no .glsl file directly in its folder, where others look for it: put one there, such as ${name}/${name}.glsl` };
	const needed = new Set<string>();
	for (const rel of code) {
		const told = await inTime().read('main.frag', {
			read(path): FileAnswer {
				if (path === 'main.frag') return Buffer.from(`#include <${name.normalize('NFC')}/${rel.normalize('NFC')}>\nvoid main() {}\n`);
				const [lib, from = '', ...rest] = path.split('/');
				if (lib !== 'lib' || !rest.length) return null;
				if (from === name.normalize('NFC')) return [...files].find(([one]) => one.normalize('NFC') === rest.join('/'))?.[1] ?? null;
				needed.add(from);
				const found = folder.find(`${name}/${path}`);
				return found !== null && folder.kind(found) === 'file' ? folder.bytes(found, SHADER_BYTES) : null;
			},
			list: () => null,
		});
		if (told.errors) return { refused: told.errors.slice(0, 3).map(({ file, line, message }) => `${(file ?? rel).replace(`lib/${name}/`, '')}${line ? `:${line}` : ''}: ${message}`).join('; '), hung: told.hung };
	}
	for (const need of needed) if (!Object.hasOwn(libraries, need)) return { refused: unnamedProblem(need) };
	return addingProblem(name.normalize('NFC'), files, libraries, inTime);
}

/** Why the app could not add the library under `name`, in the app's words: it copies every file but the demo `main.frag`, and all they name has to come along. */
async function addingProblem(name: string, files: Map<string, Buffer>, libraries: Record<string, string>, inTime: () => Loader): Promise<RefusedLibrary | null> {
	const all = new Map([...files].map(([rel, bytes]) => [`${name}/${rel.normalize('NFC')}`, bytes]));
	// What it needs is published and checked by itself: here it only has to be there.
	for (const need of Object.keys(libraries)) all.set(`${name}/lib/${need}/${need}.glsl`, Buffer.alloc(0));
	all.set('main.frag', Buffer.from('void main() {}\n'));
	const unnamed = new Set<string>();
	const { errors, hung } = { hung: undefined, ...await inTime().library(name, {
		read: path => all.get(path) ?? null,
		list(folder) {
			const names = new Set<string>();
			for (const path of all.keys()) {
				if (folder && !path.startsWith(`${folder}/`)) continue;
				const [first, ...rest] = path.slice(folder ? folder.length + 1 : 0).split('/');
				names.add(`${first}${rest.length ? '/' : ''}\0`);
			}
			const need = folder.startsWith(`${name}/lib/`) ? folder.slice(name.length + 5) : '';
			if (need && !names.size) unnamed.add(need);
			return names.size ? Buffer.from([...names].join('')) : null;
		},
	}) };
	const problem = errors?.[0]?.message;
	if (!problem) return null;
	const [need] = unnamed;
	if (need) return { refused: unnamedProblem(need) };
	return { refused: /not part of the library/.test(problem) ? `${problem}; whoever adds it gets this folder alone, so put that file into it or take the line out` : problem, hung };
}

const unnamedProblem = (need: string): string => `it includes <${need}/...>, and its ${MANIFEST} does not say from which published library: "libraries": {"${need}": "author/${need}@1"}`;

function contentsOf(files: Map<string, Buffer>): string {
	const hash = crypto.createHash('sha256');
	for (const [rel, bytes] of [...files].sort(([a], [b]) => a < b ? -1 : 1)) hash.update(`${rel}\0${bytes.length}\0`).update(bytes);
	return hash.digest('hex');
}

/** The number, and the days, of a library whose files are `contents` now. */
export function nextOf(past: LibraryRecord | undefined, contents: string, today: string): Pick<LibraryRecord, 'version' | 'since' | 'changed'> {
	if (!past) return { version: 1, since: today, changed: today };
	const { version, since, changed } = past;
	return past.contents === contents ? { version, since, changed } : { version: version + 1, since, changed: today };
}

/**
 * The older versions the site keeps when it offers `version` after `before`: the newest ones that fit
 * into the limit, and the numbers of those that do not. A number that today's build gives again, or has
 * not reached, is not kept.
 */
export function olderVersions(before: Library | undefined, version: number): { versions: NonNullable<Library['versions']>; dropped: number[] } {
	const had: NonNullable<Library['versions']> = before ? { ...before.versions, [before.version]: before.zip } : {};
	const older = Object.entries(had).filter(([number]) => Number(number) < version).sort(([a], [b]) => Number(b) - Number(a));
	let bytes = 0;
	let kept = 0;
	for (const [, zip] of older) {
		bytes += zip.bytes;
		if (bytes > MOST_OLDER_BYTES) break;
		kept++;
	}
	return { versions: Object.fromEntries(older.slice(0, kept)), dropped: older.slice(kept).map(([number]) => Number(number)).reverse() };
}

/** What the build says when it lets older versions go. */
export const droppedProblem = (dropped: number[]): string => `the ZIPs of its older versions are together more than ${MOST_OLDER_BYTES >> 20} MiB, so the site no longer keeps ${dropped.length > 1 ? 'versions' : 'version'} ${dropped.join(', ')}; whoever changed ${dropped.length > 1 ? 'one of them' : 'it'} cannot have those changes carried into an update`;

/** Those that the app can add with all they need, which is listed too; the others are told to `refuse`. */
export function withTheirNeeds(libraries: Library[], versions: Versions, refuse: (id: string, why: string) => void): Library[] {
	const listed = new Map(libraries.map(library => [library.id, library]));
	for (;;) {
		const wrong = [...listed.values()].flatMap(library => {
			const why = needsProblem(library, listed, versions);
			return why ? [{ id: library.id, why }] : [];
		});
		if (!wrong.length) return [...listed.values()];
		for (const { id, why } of wrong) {
			refuse(id, why);
			listed.delete(id);
		}
	}
}

/** Why the app does not add a library with all it needs (Site.libraryOf), or null. */
function needsProblem(library: Library, listed: ReadonlyMap<string, Library>, { moved, libraries: records }: Versions): string | null {
	const all = [library];
	/** The folders in `lib/`, of which two that differ only by case are one. */
	const folders = new Map([[library.name.toLowerCase(), library.id]]);
	let bytes = 0;
	for (const one of all) {
		// The ZIP's own list of its files counts in the app too, and is smaller than the ZIP.
		bytes += (records[one.id]?.bytes ?? 0) + one.zip.bytes;
		for (const [folder, value] of Object.entries(one.libraries)) {
			const id = value.replace(/@\d+$/, '');
			const needed = listed.get(id) ?? listed.get(moved[id] ?? '');
			if (!needed) {
				if (one === library) return `it needs ${id}, which is not a listed library`;
				continue;   // that one is refused, and this one in the next round
			}
			const has = folders.get(folder.toLowerCase());
			if (has === undefined) {
				folders.set(folder.toLowerCase(), needed.id);
				all.push(needed);
			} else if (has !== needed.id) return `it needs ${has} and ${needed.id} under the one name "${folder}", and a shader's lib/ has room for one: use the same in both places, or give one another name in the manifest and in the lines that include it`;
			if (all.length > MOST_TOGETHER) return `with all that it needs it is more than ${MOST_TOGETHER} libraries, and the app does not add so many at once; put some of them together`;
		}
	}
	for (const [folder, id] of folders) {
		const name = listed.get(id)?.name ?? folder;
		if (folder !== name.toLowerCase() && !folders.has(name.toLowerCase()) && records[id]?.namesItself) return `it needs ${id} under the name "${folder}", but the files of that library include each other as <${name}/...>: call it "${name}" in the manifest and in the lines that include it`;
	}
	return bytes > MOST_BYTES ? `with the ${all.length - 1} libraries it needs it is larger than ${MOST_BYTES >> 20} MiB unpacked, and the app does not add that much at once; make its files smaller, or let it need less` : null;
}
