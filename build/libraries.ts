// The libraries an author lists: folders of code that others include, under the heading "Libraries" of the README.
// Nothing is drawn. Each has a number that goes up when its files change, and a ZIP that is the whole folder
// (FORMAT.md, Libraries).
import crypto from 'node:crypto';
import type { Library } from '../format/site.ts';
import type { Checkout } from './candidates.ts';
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
const MANIFEST = 'shader-project.json';
/** What a manifest says of a published library: its id, and the version it was taken in. */
const PUBLISHED = /^([^/@\s]+\/[^/@\s]+)@[1-9]\d*$/;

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
}

export async function prepareLibrary(listed: ListedLibrary, { repository, folder, fromTop }: Checkout, loader: Loader): Promise<PreparedLibrary | { refused: string }> {
	const { name, line } = listed;
	const problem = nameProblem(name)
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
		const wrong = await problemOf(listed, files, libraries, folder, loader);
		if (wrong) return { refused: wrong };
		return { listed, licence, files, libraries, contents: contentsOf(files) };
	} catch (thrown) {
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
		if (typeof value !== 'string' || !PUBLISHED.test(value)) return `it needs "${key}" from ${JSON.stringify(value)}; others can only fetch a published library, "author/name@version"`;
	}
	return sorted(libraries as Record<string, string>);
}

/** What the app's loader says of its files, each included into a shader that has nothing else; null when nothing. */
async function problemOf({ name }: ListedLibrary, files: Map<string, Buffer>, libraries: Record<string, string>, folder: Sandbox, loader: Loader): Promise<string | null> {
	const code = [...files.keys()].filter(rel => rel.endsWith('.glsl'));
	if (!code.length) return 'it has no .glsl file to include';
	const needed = new Set<string>();
	for (const rel of code) {
		const told = await loader.read('main.frag', {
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
		if (told.errors) return told.errors.slice(0, 3).map(({ file, line, message }) => `${(file ?? rel).replace(`lib/${name}/`, '')}${line ? `:${line}` : ''}: ${message}`).join('; ');
	}
	for (const need of needed) if (!Object.hasOwn(libraries, need)) return `it includes <${need}/...>, and its ${MANIFEST} does not say from which published library: "libraries": {"${need}": "author/${need}@1"}`;
	return null;
}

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

/** Those whose own libraries are all listed too; the others are told to `refuse`. */
export function withTheirNeeds(libraries: Library[], { moved }: Versions, refuse: (id: string, why: string) => void): Library[] {
	const ids = new Set(libraries.map(({ id }) => id));
	const lacks = ({ libraries: needs }: Library): string | undefined => Object.values(needs).map(value => value.replace(/@\d+$/, '')).find(id => !ids.has(id) && !ids.has(moved[id] ?? ''));
	for (;;) {
		const without = libraries.filter(library => ids.has(library.id) && lacks(library) !== undefined);
		if (!without.length) return libraries.filter(({ id }) => ids.has(id));
		for (const library of without) refuse(library.id, `it needs ${lacks(library)}, which is not a listed library`);
		for (const { id } of without) ids.delete(id);
	}
}
