// The words the search finds a shader by, and their names in the app's languages: the app's own Tags and TagWords
// read them (java/words), so the site and the app's search agree. They are asked for in a process of their own.
import { spawnSync } from 'node:child_process';
import { javaTool, loaderClasses, loaderVersion, NO_JAVA, WORDS_CLASS } from './app.ts';

/** The most words of a shader, and the most characters of one: what a hostile file says beyond that is left out. */
export const MOST_TAGS = 32;
export const MOST_OF_TAG = 40;

/** As much of a file as the app's search reads (Description.LIMIT). */
const READ = 256 * 1024;

function ask(texts: (string | Buffer)[]): unknown {
	const input = Buffer.concat(texts.flatMap(text => {
		const bytes = Buffer.from(text);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(bytes.length);
		return [length, bytes];
	}));
	const classes = loaderClasses(loaderVersion());
	const { status, stdout, error } = spawnSync(javaTool('java'), ['-XX:+ExitOnOutOfMemoryError', '-XX:-UsePerfData', '-cp', classes, WORDS_CLASS], { input, env: { PATH: process.env.PATH }, timeout: 20_000, maxBuffer: 64 * 1024 * 1024 });
	if (error && 'code' in error && error.code === 'ENOENT') throw new Error(NO_JAVA);
	if (status !== 0) throw new Error('the app\'s reader of the search words did not finish');
	return JSON.parse(stdout.toString('utf8'));
}

/** The words of the shader of these files, by their paths in the author's folder: those of `first`, the file that runs, come first. */
export function tagsOf(files: ReadonlyMap<string, Buffer>, first: string): string[] {
	const paths = [...files.keys()].sort((a, b) => Number(b === first) - Number(a === first) || (a < b ? -1 : 1));
	const words = ask(['tags', ...paths.flatMap(rel => [rel, files.get(rel)!.subarray(0, READ)])]) as string[];
	return words.filter(word => [...word].length <= MOST_OF_TAG).slice(0, MOST_TAGS);
}

/** For each of `words` the app's table knows: its name in English, German, Russian, Ukrainian and both Chinese. */
export function namesOf(words: Iterable<string>): Record<string, string[]> {
	const all = [...new Set(words)].sort();
	return all.length ? ask(['names', ...all]) as Record<string, string[]> : {};
}
