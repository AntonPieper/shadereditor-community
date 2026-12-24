// versions.json: what was last good, and what hangs on a shader's id. One line for each author and each
// shader, keys sorted, so that a commit of the file shows what changed.
import fs from 'node:fs';
import type { Day, Standing, Subject } from '../format/site.ts';

export interface AuthorRecord {
	address: string;
	/** The last commit that was built completely, and the version of the checks it was built by; null before that. */
	commit: string | null;
	checks: number | null;
	/** The version of the app's loader its shaders were read by (app.ts). */
	loader?: string;
}

export interface ShaderRecord extends Standing {
	author: string;
	commit: string;
	checks: number;
	/** Of its ZIP. */
	sha256: string;
	/** The file that runs, from the top of the repository. */
	file: string;
	/** The wallpaper rule does not object to it. */
	calm: boolean;
	/** Where its heading puts it; missing in a record from before there were subjects. */
	subject?: Subject | null;
	/** Its folder in its subject, kept while it still fits (subjects.ts). */
	folder?: string;
	since: Day;
	changed: Day;
}

/** A library's record stays when it is no longer listed, so that no number is given twice. */
export interface LibraryRecord {
	author: string;
	/** The last commit it was listed at. */
	commit: string;
	/** Its folder, from the top of the repository. */
	folder: string;
	/** The SHA-256 of its files and their paths. */
	contents: string;
	/** How large its files are together. */
	bytes: number;
	/** Its files include each other by its name, so it works under no other. */
	namesItself?: true;
	/** The version of the checks and of the app's loader that took these files. */
	checks?: number;
	loader?: string;
	version: number;
	since: Day;
	changed: Day;
}

export interface Versions {
	version: 1;
	authors: Record<string, AuthorRecord>;
	shaders: Record<string, ShaderRecord>;
	libraries: Record<string, LibraryRecord>;
	/** Old id to new id. */
	moved: Record<string, string>;
}

export const emptyVersions = (): Versions => ({ version: 1, authors: {}, shaders: {}, libraries: {}, moved: {} });

export function readVersions(file: string | undefined): Versions {
	if (!file || !fs.existsSync(file)) return emptyVersions();
	const read = JSON.parse(fs.readFileSync(file, 'utf8')) as Versions;
	return { ...emptyVersions(), ...read };
}

/** The same object with its keys in order. */
export function sorted<T>(object: Record<string, T>): Record<string, T> {
	return Object.fromEntries(Object.entries(object).sort(([a], [b]) => a < b ? -1 : 1));
}

export function formatVersions({ authors, shaders, libraries, moved }: Omit<Versions, 'version'>): string {
	const inOrder = (record: object): object => sorted({ ...record });
	const sections = [
		section('authors', authors, inOrder),
		section('shaders', shaders, inOrder),
		section('libraries', libraries, inOrder),
		section('moved', moved, id => id),
	];
	return `{\n"version": 1,\n${sections.join(',\n')}\n}\n`;
}

function section<T>(name: string, records: Record<string, T>, show: (record: T) => unknown): string {
	const lines = Object.entries(sorted(records)).map(([key, record]) => `${JSON.stringify(key)}: ${JSON.stringify(show(record))}`);
	return `"${name}": {\n${lines.join(',\n')}${lines.length ? '\n' : ''}}`;
}
