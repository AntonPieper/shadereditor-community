// Reads the data the build has written (FORMAT.md, version 1).
import fs from 'node:fs';
import path from 'node:path';
import type { RunFile } from '../../format/run.ts';
import type { Entry, Index, ListPage, MovedIds, SearchFile } from '../../format/site.ts';
import { usedUniforms } from '../../build/groups.ts';
import { LISTS } from './words.ts';

const DATA = path.resolve(process.env.DATA || '../site');

/** What the file holds is FORMAT.md's promise. */
const read = <File>(rel: string): File => JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8')) as File;

function readIndex(): Index {
	const index = read<Index>('index.json');
	if (index.version !== 1) throw new Error(`index.json is written in a newer form (${String(index.version)}) than these pages read`);
	return index;
}

export const index = readIndex();

/** The list's own repository, where `add` is a heading of its README; null when there is none. */
export const repository = index.add?.replace(/#.*$/, '') ?? null;

/** The lists that hold something, in the order shown. */
export const lists = LISTS.filter(({ key }) => key === 'new' ? index.shaders > 0 : index.groups[key] > 0);

/** All pages of a list. */
export function pagesOf(key: string): ListPage[] {
	const first = read<ListPage>(`lists/${key}-1.json`);
	const rest = Array.from({ length: first.pages - 1 }, (_, i) => read<ListPage>(`lists/${key}-${i + 2}.json`));
	return [first, ...rest];
}

/** The author's name in an id. */
export const authorOf = (id: string): string => id.slice(0, id.indexOf('/'));

/** Everybody who has a shader here. */
export function authors(): string[] {
	const { fields, shaders } = read<SearchFile>('search.json');
	const id = fields.indexOf('id');
	return [...new Set(shaders.map(row => authorOf(String(row[id] ?? ''))))];
}

export const allShaders = (): Entry[] => authors().flatMap(author => pagesOf(`by-${author}`)).flatMap(page => page.shaders);

/** Old id and new id of the shaders that were renamed or moved. */
export const moves = (): [from: string, to: string][] => Object.entries(read<MovedIds>('moved-ids.json').moved);

/** The version of the files of runs/ that the engine of these pages reads. */
const RUNS: RunFile['version'] = 5;

/**
 * The file a shader runs from. One that another engine was given stays in the data until the shader is drawn again
 * (its author may be out of reach): until then it has a picture and no Run.
 */
export function runOf({ run }: Entry): string | null {
	if (run === null || !fs.existsSync(path.join(DATA, run))) return run;
	return read<{ version: number }>(run).version === RUNS ? run : null;
}

/** The uniforms of the app that the code of a shader declares and uses, what it asks for as `input touchEvents`, and `keep` when a pass keeps what it drew. */
export function usesOf(shader: Entry): Set<string> {
	const run = runOf(shader);
	if (run === null || !fs.existsSync(path.join(DATA, run))) return new Set();
	const { programs, passes, sound } = read<RunFile>(run).plan;
	const uses = usedUniforms(programs.flatMap(({ lines, vertex }) => [...lines, ...vertex?.lines ?? []].join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ')).join('\n'));
	for (const { what } of programs.flatMap(program => program.asks ?? [])) uses.add(`input ${what}`);
	for (const { source } of passes.flatMap(pass => pass.inputs)) if (source.word) uses.add(`input ${source.word}`);
	if (sound) uses.add('own sound');
	if (passes.some(pass => pass.keep)) uses.add('keep');
	return uses;
}
