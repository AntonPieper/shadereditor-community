// npm run loader: compiles the app's own loader for the build. Its classes come from the app's repository at one commit
// (app.ts), unchanged; javac compiles them together with what reads a shader through them (java/reader) and
// stand-ins for what they name of Android (java/standins). What it makes is in dist/ and is made once.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_COMMIT, classesOf, DIST, JAVA, javaTool, loaderVersion, NO_JAVA, OURS, READER_CLASS } from './app.ts';
import { fetchFolders } from './fetch.ts';
import { messageOf } from './text.ts';

const APP = 'https://github.com/AntonPieper/ShaderEditor';
const SOURCES = 'app/src/main/java';
const TEXTS = 'app/src/main/res/values';

function compileLoader(): void {
	const classes = classesOf(loaderVersion());
	if (fs.existsSync(classes)) return;
	const { stdout, status } = spawnSync(javaTool('javac'), ['-version'], { encoding: 'utf8' });
	if (status !== 0 || Number(/\d+/.exec(stdout)?.[0]) < JAVA) throw new Error(NO_JAVA);

	const app = path.join(DIST, 'app', APP_COMMIT);
	if (!fs.existsSync(app)) whole(app, dir => fetchFolders(APP, APP_COMMIT, [SOURCES, TEXTS], dir));
	whole(classes, dir => {
		const made = path.join(dir, 'made');
		writeTextNames(path.join(app, TEXTS), made);
		// A class is looked for in this order, so a stand-in comes before the app's class of the same name.
		const sources = [made, path.join(OURS, 'reader'), path.join(OURS, 'standins'), path.join(app, SOURCES)];
		execFileSync(javaTool('javac'), [
			'-d', dir, '--release', String(JAVA), '-encoding', 'UTF-8', '-proc:none', '-implicit:class',
			'-sourcepath', sources.join(path.delimiter), path.join(OURS, 'reader', `${READER_CLASS.replaceAll('.', '/')}.java`),
		], { stdio: 'inherit' });
	});
}

/** Android's tools make the class R from the names of the app's texts. */
function writeTextNames(texts: string, to: string): void {
	const names = [...fs.readFileSync(path.join(texts, 'strings.xml'), 'utf8').matchAll(/<string name="(\w+)"/g)].map(([, name]) => name);
	const dir = path.join(to, 'de/markusfisch/android/shadereditor');
	fs.mkdirSync(dir, { recursive: true });
	const constants = names.map((name, index) => `\t\tpublic static final int ${name} = ${index};`);
	fs.writeFileSync(path.join(dir, 'R.java'), `package de.markusfisch.android.shadereditor;\n\npublic final class R {\n\tpublic static final class string {\n${constants.join('\n')}\n\t}\n}\n`);
}

/** Make a folder that is there only when all of it is. */
function whole(dir: string, make: (dir: string) => void): void {
	const unfinished = `${dir}.${process.pid}`;
	fs.mkdirSync(unfinished, { recursive: true });
	try {
		make(unfinished);
		fs.renameSync(unfinished, dir);
	} finally {
		fs.rmSync(unfinished, { recursive: true, force: true });
	}
}

try {
	compileLoader();
} catch (thrown) {
	console.error(messageOf(thrown));
	process.exitCode = 1;
}
