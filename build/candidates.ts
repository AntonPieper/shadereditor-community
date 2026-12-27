// The shaders a folder's README lists, and everything about them that needs no drawing.
import { shaderFolder } from '../format/addresses.ts';
import { addExplanation } from './explanation.ts';
import { isLibraries } from './libraries.ts';
import { findLicence, findNotices, type Licence } from './licence.ts';
import { nameProblem } from './names.ts';
import { ownPicture, type OwnPicture } from './own-picture.ts';
import { tagsOf } from './words.ts';
import type { Loader, Refused } from './loader.ts';
import { loadShader, SHADER_BYTES, type LoadedShader } from './project.ts';
import { HEAD, sections } from './readme.ts';
import { Sandbox } from './sandbox.ts';
import { messageOf, textProblem, tidy } from './text.ts';
import { namesProblem } from './zip.ts';

/** The most characters of a name, a sentence and the author's part of an id. */
const MOST_OF = { name: 48, line: 140, path: 100 };

/** A shader a README lists, or a file it lists that cannot be one (`refused`). */
export interface Candidate {
	id: string;
	/** What the README links to: a .frag, or a folder with a main.frag. */
	entry: string;
	/** The id without the author's name. */
	path: string;
	/** The text of the link, and the sentence after it. */
	text: string;
	line: string | null;
	heading: string | null;
	/** The file that runs. */
	rel: string;
	refused: string | null;
}

/**
 * The shaders the README `text` of an author's folder lists, in order. What it links to that is no shader is left out, and no error.
 * A linked folder with no main.frag but a README of its own is read the same way, one level: its shaders are listed where the
 * link stands, with the text of the link as their heading (`under`); a folder in it is left out.
 */
export function candidatesOf(author: string, folder: Sandbox, text: string, under: { dir: string; heading: string } | null = null): Candidate[] {
	const found: Candidate[] = [];
	const at = under ? `${under.dir}/` : '';
	for (const { heading, entries } of sections(text, new Set(folder.list('')))) {
		if (!under && isLibraries(heading)) continue;
		for (const listed of entries) {
			const { entry } = listed;
			let kind: 'file' | 'folder' | null;
			let refused: string | null = null;
			try {
				kind = shaderKind(folder, entry);
				if (!kind && !under && folder.kind(entry) === 'folder') {
					const inside = readmeIn(folder, entry);
					if (inside !== null) found.push(...candidatesOf(author, new Sandbox(folder.abs(entry)), inside, { dir: entry, heading: listed.text }));
				}
			} catch (thrown) {
				kind = 'file';
				refused = messageOf(thrown);
			}
			if (!kind) continue;
			const isFile = kind === 'file';
			const path = (isFile ? entry.replace(/\.frag$/i, '') : entry).normalize('NFC');
			found.push({ ...listed, id: `${author}/${path || entry}`, path, heading: under ? under.heading : heading, rel: `${at}${isFile ? entry : `${entry}/main.frag`}`, refused });
		}
	}
	return found;
}

/** The text of the README of a folder in `folder`, which may be written README.md in any case; null when there is none. */
function readmeIn(folder: Sandbox, dir: string): string | null {
	const names = folder.list(dir).filter(name => /^readme\.md$/i.test(name));
	const name = names.includes('README.md') ? 'README.md' : names[0];
	return name === undefined ? null : new TextDecoder('utf-8').decode(folder.bytes(`${dir}/${name}`, HEAD));
}

/** Whether an entry is a shader of one file, or a folder with a main.frag; null when it is none. */
function shaderKind(folder: Sandbox, entry: string): 'file' | 'folder' | null {
	const kind = folder.kind(entry);
	const isShader = kind === 'file' ? /\.frag$/i.test(entry) : kind === 'folder' && folder.kind(`${entry}/main.frag`) === 'file';
	return isShader ? kind : null;
}

/** A candidate with nothing against it but what drawing it may show. */
export interface PreparedShader {
	candidate: Candidate;
	name: string;
	line: string;
	load: LoadedShader;
	/** The words the search finds it by (words.ts). */
	tags: string[];
	licence: Licence;
	/** What goes into its ZIP, by path. */
	files: Map<string, Buffer>;
	/** What of its explanation could not go into the ZIP, a sentence each. */
	left: string[];
	/** The picture that stands in when the build cannot draw it. */
	own: OwnPicture;
}

/** Why a candidate is refused; `hung` when reading it does not finish. */
export interface Unprepared {
	refused: string;
	hung?: true;
}

/** Where an author's shaders are, read: the whole repository, and the folder in it. */
export interface Checkout {
	repository: Sandbox;
	folder: Sandbox;
	/** The path of a file of the folder from the top of the repository. */
	fromTop(rel: string): string;
}

/** Everything about a candidate that needs no drawing, or why it is refused. `taken` has the ids so far, in lower case, and whose they are. */
export async function prepare(candidate: Candidate, { repository, folder, fromTop }: Checkout, taken: Map<string, string>, loader: Loader): Promise<PreparedShader | Unprepared> {
	if (candidate.refused) return { refused: candidate.refused };
	const name = tidy(candidate.text) || candidate.path;
	const line = tidy(candidate.line ?? '');
	const problem = nameProblem(candidate.entry)
		?? textProblem(candidate.path, 'its file name', MOST_OF.path)
		?? textProblem(name, 'its name (the text of the link)', MOST_OF.name)
		?? (line ? textProblem(line, 'its sentence (the text after the link)', MOST_OF.line) : null)
		?? (shaderFolder(candidate.path).split('/').some(folder => Buffer.byteLength(folder) > 255) ? 'its name is too long for the address of its page' : null);
	if (problem) return { refused: problem };

	const key = candidate.id.toLowerCase();
	const same = taken.get(key);
	if (same !== undefined) return { refused: `it has the same id as ${same}; ids differ by more than case` };
	taken.set(key, candidate.rel.replace(/\/main\.frag$/i, ''));

	const load = await loadShader(loader, folder, candidate.rel);
	if (load.errors) return { refused: describeErrors(load, candidate.rel), hung: load.hung };
	const licence = findLicence(repository, fromTop(candidate.rel));
	if ('problem' in licence) return { refused: `no licence: ${licence.problem}` };

	const files = new Map(load.files);
	if (!files.has('LICENSE')) files.set('LICENSE', Buffer.from(licence.text, 'utf8'));
	const notices = findNotices(repository, licence);
	if ('problem' in notices) return { refused: notices.problem };
	for (const [name, bytes] of notices) if (!files.has(name)) files.set(name, bytes);
	if (files.size > load.mostFiles) return { refused: `its ZIP would hold ${files.size} files, and the app opens none with more than ${load.mostFiles}` };
	let total = 0;
	for (const bytes of files.values()) total += bytes.length;
	if (total > SHADER_BYTES) return { refused: `its files and the notices of others beside its licence together are larger than ${SHADER_BYTES >> 20} MiB` };
	const unzippable = namesProblem([...files.keys()]);
	if (unzippable) return { refused: `its ZIP could not be imported by the app: ${unzippable}` };
	const left = addExplanation(folder, candidate.rel, files, { files: load.mostFiles, bytes: SHADER_BYTES });
	return { candidate, name, line, load, licence, files, left, own: ownPicture(folder, candidate.rel, files, load.mostFiles), tags: tagsOf(load.files, candidate.rel) };
}

/** The first three. */
export function describeErrors({ errors, count }: Refused, rel: string): string {
	const first = errors.slice(0, 3).map(({ file, line, message }) => `${file ?? rel}${line ? `:${line}` : ''}: ${message}`);
	const more = count > 3 ? ` (and ${count - 3} more problems)` : '';
	return first.join('; ') + more;
}
