// Which app it is whose loader reads the shaders, and where its classes are once `npm run loader`
// (compile-loader.ts) has made them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The commit of the app whose loader decides what a shader is. To move it, change this line. */
export const APP_COMMIT = 'c0051bd747131657de82acf0b8243bfae136a832';

/** The class with the main method (java/reader). */
export const READER_CLASS = 'de.markusfisch.android.shadereditor.opengl.SiteLoader';

export const JAVA = 17;
export const NO_JAVA = `the app's loader needs a JDK, version ${JAVA} or newer: install one, and set JAVA_HOME to it if java and javac are not on the PATH`;

const ROOT = path.join(import.meta.dirname, '..');
export const DIST = path.join(ROOT, 'dist');
/** The Java of this repository. */
export const OURS = path.join(ROOT, 'java');

/** A program of the JDK. */
export const javaTool = (name: 'java' | 'javac'): string => process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name) : name;

/** Changes with everything the loader's answer depends on: the app's commit, and the Java of this repository. */
export function loaderVersion(): string {
	const hash = crypto.createHash('sha256').update(APP_COMMIT);
	for (const file of fs.readdirSync(OURS, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.java')).sort()) {
		hash.update(`\0${file}\0`).update(fs.readFileSync(path.join(OURS, file)));
	}
	return hash.digest('hex').slice(0, 12);
}

export const classesOf = (version: string): string => path.join(DIST, 'loader', version);

/** Where the compiled loader is. */
export function loaderClasses(version: string): string {
	const classes = classesOf(version);
	if (!fs.existsSync(classes)) throw new Error('the app\'s loader is not compiled: npm run loader');
	return classes;
}
