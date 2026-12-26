// npm run engine: makes the app's own engine a script for a browser, dist/gallery/engine-<hash>.js. Its classes come
// from the app's commit (app.ts), unchanged; javac compiles them with what ties them to a page (java/page) and
// stand-ins for Android (java/standins), and TeaVM turns the classes into JavaScript. What was made once is kept.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DIST, ENGINE_CLASS, javaTool, javaVersion, ours } from './app.ts';
import { ENGINE_NAME } from './compiled.ts';
import { compileJava, whole } from './java.ts';
import { messageOf } from './text.ts';

const MAVEN = 'https://repo1.maven.org/maven2/';

/** TeaVM and what it needs, by its path in Maven Central, with the SHA-256 of each file. */
const JARS: Record<string, string> = {
	'org/teavm/teavm-classlib/0.17.0/teavm-classlib-0.17.0.jar': '85a57ea6e5160aed6ba3a432ab7e0288f859fa216d32fa7ef07ec1be6a2e3f2f',
	'org/teavm/teavm-core/0.17.0/teavm-core-0.17.0.jar': '560e35ffd70535f4ebc120916e97d736b94221b79096f6cbb697270a7a578f19',
	'org/teavm/teavm-extension-apis/0.17.0/teavm-extension-apis-0.17.0.jar': '9e867f3760b1c8d86cdb18ec70e429c23fd933021c8c3bb0cc0b727eac3202c0',
	'org/teavm/teavm-extension-spi-util/0.17.0/teavm-extension-spi-util-0.17.0.jar': 'd94e8d4478c4186d18b657cb67654851d38b9f51d372dc7e7e54e0f3a24347c9',
	'org/teavm/teavm-extension-spi/0.17.0/teavm-extension-spi-0.17.0.jar': '257c8fd341f9eb93052b9eec17c0bb9136bb3d2b1a70f3c4f60061bb203e5260',
	'org/teavm/teavm-interop/0.17.0/teavm-interop-0.17.0.jar': '5c8511d71ae6f6d2ca913130393b64a959303e521727b2d9c1a9b1e14519216f',
	'org/teavm/teavm-jso-apis/0.17.0/teavm-jso-apis-0.17.0.jar': '32d28e39957a41404f53a14c2447d980c7b5074a92414d0972014f448a46fcb2',
	'org/teavm/teavm-jso-impl/0.17.0/teavm-jso-impl-0.17.0.jar': 'ac27263840abed0828a6de4849f30e5a878231b9ab4e956ee621b56133e41f77',
	'org/teavm/teavm-jso/0.17.0/teavm-jso-0.17.0.jar': '58b337b93924106bf819c45890c7c231a0c740145afe77795f1e0f099f621d71',
	'org/teavm/teavm-metaprogramming-api/0.17.0/teavm-metaprogramming-api-0.17.0.jar': '00f053ad35ff78312e48eebbf4e1c6cf5f7a1e759b2432ba0b60d6f111bb3bdd',
	'org/teavm/teavm-metaprogramming-impl/0.17.0/teavm-metaprogramming-impl-0.17.0.jar': '6d2467f92848fb77891a4990e90bdab3e821a08cb5384065eb4a72f9cad22ec9',
	'org/teavm/teavm-platform/0.17.0/teavm-platform-0.17.0.jar': '8a4cf8f10b9bbdb0874d80a7144e43913a299388472c2ff9a411602acc9b5d1f',
	'org/teavm/teavm-relocated-libs-asm-analysis/0.17.0/teavm-relocated-libs-asm-analysis-0.17.0.jar': '8ce092f26dc44cffbfd6a23067b0ae43e32f9ddb29efd6e4eed93095a454b04a',
	'org/teavm/teavm-relocated-libs-asm-commons/0.17.0/teavm-relocated-libs-asm-commons-0.17.0.jar': 'b877abd3af4f9ae2650aa0cb3577fcbdd66a9a1a1181d545d5f1f20070ea5924',
	'org/teavm/teavm-relocated-libs-asm-tree/0.17.0/teavm-relocated-libs-asm-tree-0.17.0.jar': 'e0bd21e6734b1f060c0553c66fe20292f49d146858aec1f1ecfe21f6417885f6',
	'org/teavm/teavm-relocated-libs-asm-util/0.17.0/teavm-relocated-libs-asm-util-0.17.0.jar': 'c69ce1813eaa66643361b70b3f07c13ca924185280c237c832774a2f85eaf431',
	'org/teavm/teavm-relocated-libs-asm/0.17.0/teavm-relocated-libs-asm-0.17.0.jar': '59deba713805038fb9ceb76f002e3ae0e9660ec9815875917f08e0a235b7b1a2',
	'org/teavm/teavm-relocated-libs-hppc/0.17.0/teavm-relocated-libs-hppc-0.17.0.jar': '7b82fedf747e0bf5d7a50acece86a8a684901e469165a3c5621c653128df4cd6',
	'org/teavm/teavm-relocated-libs-rhino/0.17.0/teavm-relocated-libs-rhino-0.17.0.jar': 'ea776a11f0233ba9e3fd12faf81cca2101b42443d0d22084e2627898fd7ee76e',
	'org/teavm/teavm-tooling/0.17.0/teavm-tooling-0.17.0.jar': 'fbbcd0cb218267ffcf4acbd7c1f2c95601003e9a81036fefddf9ab99772a2f96',
	'commons-cli/commons-cli/1.11.0/commons-cli-1.11.0.jar': '8f7f8605d68e15bf32db61ec94eac6fdafc51b1bdbe1e0e0802b57d23f387792',
	'com/jcraft/jzlib/1.1.3/jzlib-1.1.3.jar': '89b1360f407381bf61fde411019d8cbd009ebb10cff715f3669017a031027560',
	'joda-time/joda-time/2.12.2/joda-time-2.12.2.jar': '8d4d807adc8e92a83913d9ccd61e634b4907c78d88f3016d06b3b3d2b4795a02',
};

const hashOf = (content: string | Uint8Array): string => crypto.createHash('sha256').update(content).digest('hex');

/** The jars, each fetched once. One that is not what it was is never used. */
async function fetchJars(): Promise<string[]> {
	const dir = path.join(DIST, 'jars');
	fs.mkdirSync(dir, { recursive: true });
	return Promise.all(Object.entries(JARS).map(async ([rel, hash]) => {
		const file = path.join(dir, path.basename(rel));
		if (fs.existsSync(file) && hashOf(fs.readFileSync(file)) === hash) return file;
		const answer = await fetch(MAVEN + rel);
		if (!answer.ok) throw new Error(`${MAVEN}${rel}: ${answer.status}`);
		const content = new Uint8Array(await answer.arrayBuffer());
		if (hashOf(content) !== hash) throw new Error(`${MAVEN}${rel} is not the file it was: its SHA-256 is ${hashOf(content)}`);
		fs.writeFileSync(file, content);
		return file;
	}));
}

/** The engine as TeaVM makes it, in a folder of its own. */
async function compileEngine(): Promise<string> {
	const made = path.join(DIST, 'engine', javaVersion(JSON.stringify(JARS)));
	if (!fs.existsSync(made)) {
		const jars = await fetchJars();
		whole(made, dir => {
			const classes = path.join(dir, 'classes');
			const compiler = path.join(dir, 'compiler');
			fs.mkdirSync(compiler);
			compileJava({ main: ENGINE_CLASS, ours: ours('page', 'standins'), jars, to: classes });
			// What TeaVM's library lacks: nothing names it in Java, so it is compiled by itself.
			const classlib = path.join(...ours('page'), 'org/teavm/classlib');
			const own = fs.readdirSync(classlib, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.java')).map(name => path.join(classlib, name));
			execFileSync(javaTool('javac'), ['-d', classes, '-classpath', jars.join(path.delimiter), ...own], { stdio: 'inherit' });
			execFileSync(javaTool('javac'), ['-d', compiler, '-classpath', jars.join(path.delimiter), path.join(...ours('compiler'), 'site', 'CompileEngine.java')], { stdio: 'inherit' });
			execFileSync(javaTool('java'), [
				'-classpath', [compiler, ...jars].join(path.delimiter), 'site.CompileEngine',
				ENGINE_CLASS, path.join(dir, 'engine.js'), [classes, ...jars].join(path.delimiter),
			], { stdio: 'inherit' });
		});
	}
	return path.join(made, 'engine.js');
}

try {
	const engine = fs.readFileSync(await compileEngine());
	const gallery = path.join(DIST, 'gallery');
	fs.mkdirSync(gallery, { recursive: true });
	for (const name of fs.readdirSync(gallery)) if (ENGINE_NAME.test(name)) fs.rmSync(path.join(gallery, name));
	fs.writeFileSync(path.join(gallery, `engine-${hashOf(engine).slice(0, 8)}.js`), engine);
} catch (thrown) {
	console.error(messageOf(thrown));
	process.exitCode = 1;
}
