// Which app it is whose loader reads the shaders and whose engine draws them, and where the loader's classes are once
// `npm run loader` (compile-loader.ts) has made them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The commit of the app that decides what a shader is and how it looks. To move it, change this line. */
export const APP_COMMIT = '9a21609eff4cd63c6429f54e375e5c956030f0c6';

/** The class with the main method (java/words). */
export const WORDS_CLASS = 'de.markusfisch.android.shadereditor.navigation.SiteWords';

/** The class with the main method (java/reader). */
export const READER_CLASS = 'de.markusfisch.android.shadereditor.opengl.SiteLoader';

/** The class with the engine of a page (java/page). */
export const ENGINE_CLASS = 'de.markusfisch.android.shadereditor.opengl.PageEngine';

export const JAVA = 17;
export const NO_JAVA = `the app's loader and engine need a JDK, version ${JAVA} or newer: install one, and set JAVA_HOME to it if java and javac are not on the PATH`;

const ROOT = path.join(import.meta.dirname, '..');
export const DIST = path.join(ROOT, 'dist');
/** The Java of this repository. */
const OURS = path.join(ROOT, 'java');
export const ours = (...folders: string[]): string[] => folders.map(folder => path.join(OURS, folder));

/** A program of the JDK. */
export const javaTool = (name: 'java' | 'javac' | 'javap'): string => process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name) : name;

/** Changes with everything that is compiled: the app's commit, the Java of this repository, and what else is given. */
export function javaVersion(more = ''): string {
	const hash = crypto.createHash('sha256').update(APP_COMMIT).update(more);
	for (const file of fs.readdirSync(OURS, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.java')).sort()) {
		hash.update(`\0${file}\0`).update(fs.readFileSync(path.join(OURS, file)));
	}
	return hash.digest('hex').slice(0, 12);
}

/** Changes with everything the loader's answer depends on. */
export const loaderVersion = (): string => javaVersion();

export const classesOf = (version: string): string => path.join(DIST, 'loader', version);

/** Where the compiled loader is. */
export function loaderClasses(version: string): string {
	const classes = classesOf(version);
	if (!fs.existsSync(classes)) throw new Error('the app\'s loader is not compiled: npm run loader');
	return classes;
}
