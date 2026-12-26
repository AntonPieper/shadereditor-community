// npm run loader: compiles the app's own loader for the build, with what reads a shader through it (java/reader) and
// stand-ins for what it names of Android (java/standins). What it makes is in dist/ and is made once.
import fs from 'node:fs';
import { classesOf, loaderVersion, ours, READER_CLASS, WORDS_CLASS } from './app.ts';
import { compileJava, whole } from './java.ts';
import { messageOf } from './text.ts';

try {
	const classes = classesOf(loaderVersion());
	if (!fs.existsSync(classes)) whole(classes, to => {
		compileJava({ main: READER_CLASS, ours: ours('reader', 'standins'), to });
		compileJava({ main: WORDS_CLASS, ours: ours('words', 'reader', 'standins'), to });
	});
} catch (thrown) {
	console.error(messageOf(thrown));
	process.exitCode = 1;
}
