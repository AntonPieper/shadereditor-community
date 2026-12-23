// Compiling the app's Java: fetched at its commit (app.ts), and compiled unchanged with the JDK that is there.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_COMMIT, DIST, JAVA, javaTool, NO_JAVA } from './app.ts';
import { fetchFolders } from './fetch.ts';

const APP = 'https://github.com/AntonPieper/ShaderEditor';
const SOURCES = 'app/src/main/java';
const TEXTS = 'app/src/main/res/values';

export interface Compilation {
	/** The class to begin with; what it names is compiled too. */
	main: string;
	/** Folders of our own Java, looked into in this order and before the app's: a stand-in takes the place of the app's class of its name. */
	ours: string[];
	jars?: string[];
	/** Where the classes go. */
	to: string;
}

/** A name that is in none of the folders, such as a class the app has renamed, ends this with javac's message. */
export function compileJava({ main, ours, jars = [], to }: Compilation): void {
	const { stdout, status } = spawnSync(javaTool('javac'), ['-version'], { encoding: 'utf8' });
	if (status !== 0 || Number(/\d+/.exec(stdout)?.[0]) < JAVA) throw new Error(NO_JAVA);
	const app = path.join(DIST, 'app', APP_COMMIT);
	if (!fs.existsSync(app)) whole(app, dir => fetchFolders(APP, APP_COMMIT, [SOURCES, TEXTS], dir));
	const made = path.join(to, 'made');
	writeTextNames(path.join(app, TEXTS), made);
	writeAppNumbers(path.join(app, SOURCES), made);
	const start = ours.map(dir => path.join(dir, `${main.replaceAll('.', '/')}.java`)).find(file => fs.existsSync(file));
	if (!start) throw new Error(`there is no ${main}`);
	execFileSync(javaTool('javac'), [
		'-d', to, '--release', String(JAVA), '-encoding', 'UTF-8', '-proc:none', '-implicit:class',
		'-classpath', jars.join(path.delimiter), '-sourcepath', [made, ...ours, path.join(app, SOURCES)].join(path.delimiter), start,
	], { stdio: 'inherit' });
}

/** Android's tools make the class R from the names of the app's texts. */
function writeTextNames(texts: string, to: string): void {
	const names = [...fs.readFileSync(path.join(texts, 'strings.xml'), 'utf8').matchAll(/<string name="(\w+)"/g)].map(([, name]) => name);
	const dir = path.join(to, 'de/markusfisch/android/shadereditor');
	fs.mkdirSync(dir, { recursive: true });
	const constants = names.map((name, index) => `\t\tpublic static final int ${name} = ${index};`);
	fs.writeFileSync(path.join(dir, 'R.java'), `package de.markusfisch.android.shadereditor;\n\npublic final class R {\n\tpublic static final class string {\n${constants.join('\n')}\n\t}\n}\n`);
}

/** What a stand-in takes from the app's class whose place it has, as `site.AppNumbers`. */
function writeAppNumbers(sources: string, to: string): void {
	const file = 'de/markusfisch/android/shadereditor/hardware/MicInputListener.java';
	const samples = /public static final int SAMPLES = (\d+);/.exec(fs.readFileSync(path.join(sources, file), 'utf8'))?.[1];
	if (!samples) throw new Error(`the app's ${file} says no SAMPLES any more`);
	const dir = path.join(to, 'site');
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, 'AppNumbers.java'), `package site;\n\npublic final class AppNumbers {\n\tpublic static final int MICROPHONE_SAMPLES = ${samples};\n}\n`);
}

/** Make a folder that is there only when all of it is. */
export function whole(dir: string, make: (dir: string) => void): void {
	const unfinished = `${dir}.${process.pid}`;
	fs.mkdirSync(unfinished, { recursive: true });
	try {
		make(unfinished);
		fs.renameSync(unfinished, dir);
	} finally {
		fs.rmSync(unfinished, { recursive: true, force: true });
	}
}
