// Libraries: what the README lists under "Libraries", its number, its ZIP and its one small file.
// The shader beside them is hidden, so nothing is drawn, but where a test says so.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { AllFile, LibraryFile, MovedIds } from '../format/site.ts';
import type { Checkout } from '../build/candidates.ts';
import { prepareLibrary } from '../build/libraries.ts';
import { Loader, type Files as Read, type Refused, type Told } from '../build/loader.ts';
import { Sandbox } from '../build/sandbox.ts';
import { good, MIT, read, skip, tmp, whyRefused, World, Bench, type BenchRun, type Files } from './helpers.ts';

const NOISE = '#ifndef NOISE\n#define NOISE\nfloat noise(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }\n#endif\n';
const readme = (...libraries: string[]): string => `# Mine\n\n## Calm\n- [Good](Good.frag) One\n\n## Libraries\n${libraries.join('\n')}\n`;
const hiddenFile = (...ids: string[]): string => {
	const file = path.join(tmp('community-hidden-'), 'hidden.md');
	fs.writeFileSync(file, ids.map(id => `- ${id}\n`).join(''));
	return file;
};
const base = (...libraries: string[]): Files => ({ LICENSE: MIT, 'Good.frag': good(), 'README.md': readme(...libraries) });
const library = ({ out }: BenchRun, id: string) => {
	const { version, library } = read<LibraryFile>(path.join(out, 'library', `${id}.json`));
	assert.equal(version, 1);
	return library;
};
const has = ({ out }: BenchRun, id: string): boolean => fs.existsSync(path.join(out, 'library', `${id}.json`));
const inZip = ({ out }: BenchRun, url: string): string[] => execFileSync('unzip', ['-Z1', path.join(out, url)], { encoding: 'utf8' }).trim().split('\n');
const versionOf = (run: BenchRun, id: string): number => library(run, id).version;

/** An author's repository and the list with it. */
function place(files: Files, name = 'anna') {
	const world = new World();
	world.commit(`${name}/s`, files);
	const bench = new Bench([[name, `https://git.test/${name}/s`]]);
	const hidden = hiddenFile(`${name}/Good`);
	return { world, bench, build: (options = {}) => bench.run({ hiddenFile: hidden, ...options }) };
}

test('a library: one file at an address made from its id, and a ZIP of the whole folder', async () => {
	const { build } = place({
		...base('- [Noise](noise/) Smooth noise'),
		NOTICE: 'by others\n',
		'noise/noise.glsl': NOISE,
		'noise/more/value.glsl': '#include "../noise.glsl"\nfloat value(vec2 p) { return noise(p); }\n',
		'noise/main.frag': 'this demo does not compile: the library is listed without a picture',
		'noise/shader-project.json': '{}\n',
		'noise/.secret': 'x',
		'noise/lib/other/other.glsl': 'float other;\n',
	});
	const run = await build();
	assert.deepEqual(run.refused, []);
	const noise = library(run, 'anna/noise');
	assert.deepEqual([noise.name, noise.line, noise.author, noise.licence, noise.version, noise.libraries, noise.was], ['noise', 'Smooth noise', 'anna', 'MIT', 1, {}, []]);
	const zip = fs.readFileSync(path.join(run.out, noise.zip.url));
	assert.deepEqual([zip.length, crypto.createHash('sha256').update(zip).digest('hex')], [noise.zip.bytes, noise.zip.sha256]);
	assert.deepEqual(inZip(run, noise.zip.url), ['noise/LICENSE', 'noise/NOTICE', 'noise/main.frag', 'noise/more/value.glsl', 'noise/noise.glsl', 'noise/shader-project.json']);
	assert.ok(fs.existsSync(path.join(run.out, noise.licenceText)));
	const all = read<AllFile>(path.join(run.out, 'all.json'));
	assert.deepEqual(all.libraries, [{ id: 'anna/noise', line: 'Smooth noise', author: 'anna', was: [] }]);
	assert.deepEqual(all.shaders, [], 'it is no shader, with its main.frag too');
});

const DEMO = 'precision mediump float;\n#include "noise.glsl"\nuniform vec2 resolution;\nvoid main() { gl_FragColor = vec4(vec3(noise(gl_FragCoord.xy / resolution)), 1.0); }\n';

test('a demo gets pictures, as a shader does, and a ZIP that has it', { skip }, async () => {
	const { world, build } = place({ ...base('- [noise](noise/) One'), 'noise/noise.glsl': NOISE, 'noise/main.frag': DEMO });
	const first = await build();
	const noise = library(first, 'anna/noise');
	assert.deepEqual([first.bare, noise.demo], [[], 'noise/main.frag']);
	for (const file of [noise.picture, noise.square]) assert.ok(fs.existsSync(path.join(first.out, file ?? 'none')), file);
	assert.equal(read<AllFile>(path.join(first.out, 'all.json')).libraries[0]?.square, noise.square);
	assert.deepEqual(inZip(first, noise.zip.url), ['noise/LICENSE', 'noise/main.frag', 'noise/noise.glsl']);
	// Unchanged, its pictures are taken over; a sentence changes nothing else.
	world.commit('anna/s', { 'README.md': readme('- [noise](noise/) Two') });
	const second = library(await build(), 'anna/noise');
	assert.deepEqual([second.line, second.picture, second.version], ['Two', noise.picture, 1]);
});

test('without a demo, or with one that is refused, the library is listed and its author reads why', { skip }, async () => {
	const { world, build } = place({
		...base('- [bare](bare/)', '- [wrong](wrong/)'),
		'bare/bare.glsl': NOISE,
		'wrong/w.glsl': 'float w;\n', 'wrong/main.frag': 'void main() { gl_FragColor = nothing; }\n',
	});
	const run = await build();
	assert.deepEqual(run.refused, []);
	for (const id of ['anna/bare', 'anna/wrong']) assert.deepEqual([library(run, id).demo, library(run, id).picture], [undefined, undefined], id);
	const why = (id: string): string => run.bare.find(one => one.id === id)?.why ?? '';
	assert.match(why('anna/bare'), /no main\.frag/);
	assert.match(why('anna/wrong'), /its demo.*nothing/);
	// The demo comes later: its pictures do.
	world.commit('anna/s', { 'bare/main.frag': DEMO.replace('noise.glsl', 'bare.glsl') });
	const later = await build();
	assert.equal(library(later, 'anna/bare').demo, 'bare/main.frag');
});

test('the number goes up when the files change, and only then', async () => {
	const { world, build } = place({ ...base('- [noise](noise/) One'), 'noise/noise.glsl': NOISE });
	const first = library(await build(), 'anna/noise');
	world.commit('anna/s', { 'README.md': readme('- [noise](noise/) Another sentence') });
	const second = library(await build({ today: '2026-06-02' }), 'anna/noise');
	assert.deepEqual([second.version, second.zip, second.changed, second.line], [1, first.zip, first.changed, 'Another sentence']);
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float more;\n` });
	const third = library(await build({ today: '2026-06-03' }), 'anna/noise');
	assert.deepEqual([third.version, third.since, third.changed], [2, '2026-06-01', '2026-06-03']);
	assert.notEqual(third.zip.sha256, first.zip.sha256);
	// Not listed for a while: its number is not given again.
	world.commit('anna/s', { 'README.md': readme() });
	assert.ok(!has(await build(), 'anna/noise'));
	world.commit('anna/s', { 'README.md': readme('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	assert.equal(versionOf(await build(), 'anna/noise'), 3);
});

const olderOf = (run: BenchRun, id: string): string[] => Object.keys(library(run, id).versions ?? {});
/** Every ZIP that an older version names is in the site, with its size and checksum. */
const checkOlder = (run: BenchRun, id: string): void => {
	for (const { url, bytes, sha256 } of Object.values(library(run, id).versions ?? {})) {
		const zip = fs.readFileSync(path.join(run.out, url));
		assert.deepEqual([zip.length, crypto.createHash('sha256').update(zip).digest('hex')], [bytes, sha256]);
	}
};

test('the site keeps the older versions from build to build, through a refusal, a rename and a repository that is gone', async () => {
	const { world, build } = place({ ...base('- [noise](noise/) One'), 'noise/noise.glsl': NOISE });
	const first = library(await build(), 'anna/noise');
	assert.equal(first.versions, undefined);
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float two;\n` });
	const second = await build();
	assert.deepEqual(library(second, 'anna/noise').versions, { 1: first.zip });
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float three;\n` });
	const third = await build();
	assert.deepEqual([olderOf(third, 'anna/noise'), library(third, 'anna/noise').versions?.['2']], [['1', '2'], library(second, 'anna/noise').zip]);
	checkOlder(third, 'anna/noise');
	// The same commit, a new sentence, and a commit that is refused.
	assert.deepEqual(olderOf(await build(), 'anna/noise'), ['1', '2']);
	world.commit('anna/s', { 'README.md': readme('- [noise](noise/) Another') });
	assert.deepEqual(olderOf(await build(), 'anna/noise'), ['1', '2']);
	world.commit('anna/s', { 'noise/noise.glsl': '#include "gone.glsl"\n' });
	const refused = await build();
	assert.deepEqual(olderOf(refused, 'anna/noise'), ['1', '2']);
	checkOlder(refused, 'anna/noise');
	world.commit('anna/s', { 'README.md': readme('- [fbm](fbm/)'), 'noise/noise.glsl': null, 'fbm/noise.glsl': `${NOISE}float three;\n` });
	const renamed = await build();
	assert.deepEqual([versionOf(renamed, 'anna/fbm'), olderOf(renamed, 'anna/fbm')], [3, ['1', '2']]);
	world.commit('anna/s', { 'fbm/noise.glsl': `${NOISE}float four;\n` });
	const fourth = await build();
	assert.deepEqual(olderOf(fourth, 'anna/fbm'), ['1', '2', '3']);
	world.remove('anna/s');
	const gone = await build();
	assert.deepEqual(olderOf(gone, 'anna/fbm'), ['1', '2', '3']);
	checkOlder(gone, 'anna/fbm');
});

test('off the site, a library or its author loses every ZIP', async () => {
	const { world, bench, build } = place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	const twoVersions = async (text: string): Promise<string[]> => {
		world.commit('anna/s', { 'README.md': readme('- [noise](noise/)'), 'noise/noise.glsl': `${NOISE}float ${text}a;\n` });
		await build();
		world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float ${text}b;\n` });
		const run = await build();
		const { zip, versions } = library(run, 'anna/noise');
		return [zip, ...Object.values(versions ?? {})].map(({ url }) => url);
	};
	const none = (run: BenchRun, urls: string[]): void => assert.deepEqual(urls.filter(url => fs.existsSync(path.join(run.out, url))), []);

	let urls = await twoVersions('x');
	const hidden = await bench.run({ hiddenFile: hiddenFile('anna/Good', 'anna/noise') });
	none(hidden, urls);
	assert.equal(library(await build(), 'anna/noise').versions, undefined, 'and they do not come back');

	urls = await twoVersions('y');
	world.commit('anna/s', { 'README.md': readme() });
	none(await build(), urls);

	urls = await twoVersions('z');
	fs.writeFileSync(path.join(path.dirname(bench.versions), 'authors.md'), '# Authors\n');
	none(await build(), urls);
});

test('a number that is published again has what the build says today', async () => {
	const { world, bench, build } = place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	await build();
	const before = fs.readFileSync(bench.versions);
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float two;\n` });
	const second = library(await build(), 'anna/noise');
	// versions.json is the one from before, so the next text is version 2 as well.
	fs.writeFileSync(bench.versions, before);
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float other;\n` });
	const run = await build();
	const again = library(run, 'anna/noise');
	assert.deepEqual([again.version, olderOf(run, 'anna/noise')], [2, ['1']]);
	assert.notEqual(again.zip.sha256, second.zip.sha256);
	assert.ok(!fs.existsSync(path.join(run.out, second.zip.url)));
});

test('beyond 8 MiB the oldest go, and the build says which', async () => {
	const { world, build } = place({ ...base('- [text](text/)'), 'text/t.glsl': 'float t;\n' });
	const next = async (): Promise<BenchRun> => {
		world.commit('anna/s', { 'text/font.bin': crypto.randomBytes(3_000_000) });
		return build();
	};
	await next();
	await next();
	const three = await next();
	assert.deepEqual([olderOf(three, 'anna/text'), three.forgotten], [['1', '2'], []]);
	const four = await next();
	assert.deepEqual([olderOf(four, 'anna/text'), four.forgotten], [['2', '3'], [{ id: 'anna/text', why: four.forgotten[0]?.why }]]);
	assert.match(four.forgotten[0]?.why ?? '', /more than 8 MiB, so the site no longer keeps version 1;/);
	assert.ok(!fs.existsSync(path.join(four.out, library(three, 'anna/text').versions?.['1']?.url ?? 'none')));
	checkOlder(four, 'anna/text');
	assert.deepEqual((await build()).forgotten, [], 'said once');
});

test('a previous site that has lost an older ZIP ends the build', async () => {
	const { world, build } = place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	await build();
	world.commit('anna/s', { 'noise/noise.glsl': `${NOISE}float two;\n` });
	const second = await build();
	fs.rmSync(path.join(second.out, library(second, 'anna/noise').versions?.['1']?.url ?? 'none'));
	await assert.rejects(build(), /ENOENT.*zips/);
});

test('renamed, it goes on under the new id, and the old one leads there', async () => {
	const { world, build } = place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	await build();
	world.commit('anna/s', { 'README.md': readme('- [fbm](fbm/)'), 'noise/noise.glsl': null, 'fbm/noise.glsl': `${NOISE}float more;\n` });
	const run = await build();
	assert.ok(!has(run, 'anna/noise'));
	assert.deepEqual([versionOf(run, 'anna/fbm'), library(run, 'anna/fbm').was], [2, ['anna/noise']]);
	assert.deepEqual(read<MovedIds>(path.join(run.out, 'moved-ids.json')).moved, { 'anna/noise': 'anna/fbm' });
});

test('what is refused, with the sentence', async () => {
	const { build } = place({
		...base('- [own](own/)', '- [out](out/)', '- [unnamed](unnamed/)', '- [empty](empty/)', '- [away](away/)', '- [needs](needs/)', '- [needs2](needs2/)', '- [a b](<a b/>)', '- [good](good/)', '- [json](json/)'),
		'own/own.glsl': NOISE, 'own/shader-project.json': '{"libraries":{"glow":"../glow"}}',
		'out/out.glsl': '#include "../secret.glsl"\n', 'secret.glsl': 'float s;\n',
		'unnamed/u.glsl': '#include <hash/hash.glsl>\n', 'unnamed/lib/hash/hash.glsl': 'float h;\n',
		'empty/README.md': 'nothing\n',
		'away/away.glsl': '#include "gone.glsl"\n',
		'needs/needs.glsl': '#include <hash/hash.glsl>\n', 'needs/lib/hash/hash.glsl': 'float h;\n', 'needs/shader-project.json': '{"libraries":{"hash":"bob/hash@2"}}',
		'needs2/n.glsl': 'float n;\n', 'needs2/shader-project.json': '{"libraries":{"needs":"anna/needs@1"}}',
		'a b/a.glsl': NOISE,
		'good/good.glsl': NOISE,
		'json/json.glsl': NOISE, 'json/shader-project.json': '{',
	});
	const run = await build();
	const why = (id: string): string => whyRefused(run, id) ?? '';
	assert.match(why('anna/own'), /"glow" from "\.\.\/glow"; others can only fetch a published library/);
	assert.match(why('anna/out'), /secret\.glsl/);
	assert.match(why('anna/unnamed'), /<hash\/\.\.\.>, and its shader-project\.json does not say from which published library/);
	assert.match(why('anna/empty'), /no \.glsl file/);
	assert.match(why('anna/away'), /gone\.glsl/);
	assert.match(why('anna/needs'), /needs bob\/hash, which is not a listed library/);
	assert.match(why('anna/needs2'), /needs anna\/needs, which/);
	assert.match(why('anna/a b'), /blank/);
	assert.match(why('anna/json'), /shader-project\.json/);
	assert.match(why('anna/good'), /same id as?|same id/, 'a shader has the name already');
	assert.deepEqual(read<AllFile>(path.join(run.out, 'all.json')).libraries, []);
});

test('what the app cannot add is refused, and nothing else is', async () => {
	const { files, refused } = read<{ files: Record<string, string>; refused: string[] }>(new URL('library-cases.json', import.meta.url).pathname);
	const names = [...new Set(Object.keys(files).filter(file => file.includes('/')).map(file => file.slice(0, file.indexOf('/'))))];
	const run = await place({ ...base(...names.map(name => `- [${name}](${name}/)`)), ...files }).build();
	assert.deepEqual(run.libraries.map(({ name }) => name).sort(), names.filter(name => !refused.includes(name)).sort(), JSON.stringify(run.refused));
	const why = (name: string): string => whyRefused(run, `anna/${name}`) ?? '';
	assert.match(why('deep'), /no \.glsl file directly in its folder.*deep\/deep\.glsl/);
	assert.match(why('shows'), /shows\/try\.frag line 1 names a file.*put that file into it/);
	assert.match(why('asks'), /<nowhere\/\.\.\.>, and its shader-project\.json does not say/);
	assert.match(why('slash'), /"x\/y" is not the name of a folder/);
	assert.match(why('clash'), /anna\/first and anna\/plain under the one name "p"/);
	assert.match(why('digits'), /nine digits/);
});

test('with all it needs, a library has the limits of the app', async () => {
	const names = Array.from({ length: 50 }, (_, i) => `n${i}`);
	const chain: Files = base(...names.map(name => `- [${name}](${name}/)`));
	names.forEach((name, i) => {
		chain[`${name}/n.glsl`] = 'float n;\n';
		chain[`${name}/shader-project.json`] = JSON.stringify({ libraries: { [i < 49 ? `n${i + 1}` : 'last']: i < 49 ? `anna/n${i + 1}@1` : 'bob/last@1' } });
	});
	const world = new World();
	world.commit('anna/s', chain);
	const large = Buffer.alloc((4 << 20) - 20_000, ' ');
	const big: Files = { LICENSE: MIT, 'Good.frag': good(), 'README.md': readme('- [last](last/)', ...['a', 'b', 'c', 'd', 'e'].map(name => `- [${name}](${name}/)`)), 'last/last.glsl': 'float last;\n' };
	['a', 'b', 'c', 'd', 'e'].forEach((name, i, all) => {
		big[`${name}/${name}.glsl`] = `float ${name};\n`;
		big[`${name}/blanks.txt`] = large;
		const next = all[i + 1];
		if (next) big[`${name}/shader-project.json`] = JSON.stringify({ libraries: { [next]: `bob/${next}@1` } });
	});
	world.commit('bob/s', big);
	const run = await new Bench([['anna', 'https://git.test/anna/s'], ['bob', 'https://git.test/bob/s']]).run({ hiddenFile: hiddenFile('anna/Good', 'bob/Good') });
	assert.deepEqual(run.refused.map(({ id }) => id).sort(), ['anna/n0', 'bob/a']);
	assert.match(whyRefused(run, 'anna/n0') ?? '', /more than 50 libraries/);
	assert.match(whyRefused(run, 'bob/a') ?? '', /with the 4 libraries it needs it is larger than 16 MiB/);
});

test('an author has 50 libraries, and is not called as the app calls its own', async () => {
	const names = Array.from({ length: 52 }, (_, i) => `n${i}`);
	const files: Files = base(...names.map(name => `- [${name}](${name}/)`));
	for (const name of names) files[`${name}/n.glsl`] = 'float n;\n';
	const run = await place(files).build();
	assert.equal(run.libraries.length, 50);
	assert.deepEqual(run.refused.map(({ id }) => id), ['anna/n50', 'anna/n51']);
	assert.match(whyRefused(run, 'anna/n51') ?? '', /lists 52 libraries, and at most 50 are taken/);
	const own = await place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE }, 'shadereditor').build();
	assert.deepEqual(own.libraries, []);
	assert.match(whyRefused(own, 'shadereditor/noise') ?? '', /under another name/);
});

test('refused in a new commit, the last good version stays; its own library, named and listed, is no hindrance', async () => {
	const { world, build } = place({
		...base('- [sdf](sdf/)', '- [hash](hash/)'),
		'hash/hash.glsl': 'float hash(float x) { return fract(x); }\n',
		'sdf/sdf.glsl': '#include <hash/hash.glsl>\n', 'sdf/lib/hash/hash.glsl': 'float hash(float x) { return fract(x); }\n', 'sdf/shader-project.json': '{"libraries":{"hash":"anna/hash@1"}}',
	});
	const first = await build();
	assert.deepEqual(first.refused, []);
	assert.deepEqual(library(first, 'anna/sdf').libraries, { hash: 'anna/hash@1' });
	assert.ok(!inZip(first, library(first, 'anna/sdf').zip.url).some(name => name.includes('/lib/')));
	world.commit('anna/s', { 'hash/hash.glsl': '#include "gone.glsl"\n' });
	const second = await build();
	assert.match(whyRefused(second, 'anna/hash') ?? '', /gone\.glsl/);
	assert.deepEqual(library(second, 'anna/hash'), library(first, 'anna/hash'));
	assert.ok(fs.existsSync(path.join(second.out, library(second, 'anna/hash').zip.url)));
});

test('hidden, it is nowhere; a repository that is gone leaves what there was', async () => {
	const { world, bench, build } = place({ ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	const first = await build();
	const away = await bench.run({ hiddenFile: hiddenFile('anna/Good', 'anna/noise') });
	assert.ok(!has(away, 'anna/noise'));
	assert.ok(!fs.existsSync(path.join(away.out, library(first, 'anna/noise').zip.url)));
	const back = await build();
	assert.equal(versionOf(back, 'anna/noise'), 1);
	world.remove('anna/s');
	assert.deepEqual(library(await build(), 'anna/noise'), library(back, 'anna/noise'));
});

test('an unchanged commit takes shader and library over', { skip }, async () => {
	const world = new World();
	world.commit('anna/s', { ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	const bench = new Bench([['anna', 'https://git.test/anna/s']]);
	const first = await bench.run();
	const second = await bench.run();
	assert.equal(second.authors.anna, 'same');
	assert.deepEqual(library(second, 'anna/noise'), library(first, 'anna/noise'));
});

/** The app's loader with a clock that every question moves on by a minute; it does not get to the end of a library whose name has "hang". */
class SlowLoader extends Loader {
	time = 0;
	asked: string[] = [];
	override read = (entry: string, files: Read): Promise<Told | Refused> => {
		this.time += 60_000;
		const text = String(files.read(entry));
		this.asked.push(text);
		if (text.includes('<hang')) return Promise.resolve({ errors: [{ file: entry, line: 0, message: 'no end' }], count: 1, hung: true });
		return super.read(entry, files);
	};
}

test('one author\'s libraries have the ten minutes of its shaders: what is published stays, the others go on, and the next run takes it up', async () => {
	const world = new World();
	const names = Array.from({ length: 50 }, (_, i) => `n${i}`);
	const files = (text: string): Files => Object.fromEntries(names.map(name => [`${name}/n.glsl`, text]));
	world.commit('anna/s', { ...base(...names.map(name => `- [${name}](${name}/)`)), ...files('float a;\n'), 'n49/n.glsl': NOISE });
	world.commit('bob/s', { ...base('- [noise](noise/)'), 'noise/noise.glsl': NOISE });
	const bench = new Bench([['anna', 'https://git.test/anna/s'], ['bob', 'https://git.test/bob/s']]);
	const run = async () => {
		const loader = new SlowLoader();
		const done = await bench.run({ hiddenFile: hiddenFile('anna/Good', 'bob/Good'), loader, now: () => loader.time });
		return { ...done, loader };
	};
	assert.equal((await bench.run({ hiddenFile: hiddenFile('anna/Good', 'bob/Good') })).libraries.length, 51);

	// All change, the last one gets a new name too: a few are new, the others stay as they are published.
	world.commit('anna/s', { ...files('float b;\n'), 'n49/n.glsl': null, 'last/n.glsl': `${NOISE}float more;\n`, 'README.md': readme(...names.slice(0, 49).map(name => `- [${name}](${name}/)`), '- [last](last/)') });
	const cut = await run();
	assert.ok(cut.loader.asked.length < 15, String(cut.loader.asked.length));
	assert.deepEqual(cut.refused, []);
	assert.ok(cut.deferred > 30);
	assert.equal(cut.libraries.length, 51);
	assert.deepEqual([versionOf(cut, 'anna/n0'), versionOf(cut, 'anna/n48'), versionOf(cut, 'anna/n49'), versionOf(cut, 'bob/noise')], [2, 1, 1, 1]);
	assert.ok(cut.log.some(line => /anna\/n48 was not looked at/.test(line)));

	// The commit does not count as built, so the next run looks at it again, here with a clock that stands still.
	const rest = await bench.run({ hiddenFile: hiddenFile('anna/Good', 'bob/Good') });
	assert.deepEqual([rest.deferred, versionOf(rest, 'anna/n48'), library(rest, 'anna/last').was], [0, 2, ['anna/n49']]);
	assert.ok(!has(rest, 'anna/n49'));
});

test('what was checked is not checked again: with the same time in every run, all of them get their turn', async () => {
	const names = Array.from({ length: 14 }, (_, i) => `n${i}`);
	const { world, build } = place({ ...base(...names.map(name => `- [${name}](${name}/)`)), ...Object.fromEntries(names.map(name => [`${name}/n.glsl`, NOISE])) });
	const run = async (loader = new SlowLoader()) => ({ ...await build({ loader, now: () => loader.time }), asked: loader.asked.filter(text => text.startsWith('#include <')).length });
	const first = await run();
	assert.deepEqual([first.libraries.length, first.waiting], [8, ['anna/n8', 'anna/n9', 'anna/n10', 'anna/n11', 'anna/n12', 'anna/n13']]);
	const second = await run();
	assert.deepEqual([second.libraries.length, second.waiting, second.asked], [14, [], 6]);
	assert.ok(second.libraries.every(({ version }) => version === 1));

	// Only what changed is asked about, and all of it when the loader is another one.
	world.commit('anna/s', { 'n3/n.glsl': `${NOISE}float more;\n` });
	const third = await run();
	assert.deepEqual([third.asked, versionOf(third, 'anna/n3'), versionOf(third, 'anna/n4')], [1, 2, 1]);
	class OtherLoader extends SlowLoader {
		override readonly version = 'another';
	}
	assert.equal((await run(new OtherLoader())).asked, 9);
});

test('the time holds within one library too', async () => {
	const world = new World();
	world.commit('anna/s', { ...base('- [many](many/)'), ...Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`many/m${i}.glsl`, 'float m;\n'])) });
	const loader = new SlowLoader();
	const run = await new Bench([['anna', 'https://git.test/anna/s']]).run({ hiddenFile: hiddenFile('anna/Good'), loader, now: () => loader.time });
	assert.ok(loader.asked.length < 15);
	assert.deepEqual([run.libraries, run.refused, run.deferred], [[], [], 1]);
});

test('after three libraries that do not finish, the rest is not tried, and what is published stays', async () => {
	const { world, build } = place({ ...base('- [z](z/)'), 'z/z.glsl': NOISE });
	await build();
	const names = ['hang1', 'hang2', 'hang3'];
	world.commit('anna/s', { 'README.md': readme(...names.map(name => `- [${name}](${name}/)`), '- [z](z/)'), ...Object.fromEntries(names.map(name => [`${name}/a.glsl`, 'float a;\n'])) });
	const loader = new SlowLoader();
	const run = await build({ loader });
	assert.equal(loader.asked.filter(text => text.includes('<hang')).length, 3);
	assert.match(whyRefused(run, 'anna/hang1') ?? '', /no end/);
	assert.match(whyRefused(run, 'anna/z') ?? '', /not checked: three shaders or libraries of this author did not finish/);
	assert.equal(versionOf(run, 'anna/z'), 1);
});

test('one that includes itself by its name is needed under that name only', async () => {
	const { build } = place({
		...base('- [self](self/)', '- [plain](plain/)', '- [other](other/)', '- [same](same/)', '- [fine](fine/)'),
		'self/self.glsl': 'float self;\n', 'self/more.glsl': '#include <self/self.glsl>\nfloat more;\n',
		'plain/plain.glsl': 'float plain;\n', 'plain/more.glsl': '#include "plain.glsl"\nfloat more;\n',
		'other/o.glsl': 'float o;\n', 'other/shader-project.json': '{"libraries":{"p":"anna/self@1"}}',
		'same/s.glsl': 'float s;\n', 'same/shader-project.json': '{"libraries":{"self":"anna/self@1"}}',
		'fine/f.glsl': 'float f;\n', 'fine/shader-project.json': '{"libraries":{"p":"anna/plain@1"}}',
	});
	const run = await build();
	assert.deepEqual(run.refused.map(({ id }) => id), ['anna/other']);
	assert.match(whyRefused(run, 'anna/other') ?? '', /needs anna\/self under the name "p", .*<self\/\.\.\.>: call it "self"/);
});

/** What is said of one library folder, by the app's own loader. */
async function check(files: Record<string, string>): Promise<string> {
	const dir = tmp('community-library-');
	fs.writeFileSync(path.join(dir, 'LICENSE'), MIT);
	fs.mkdirSync(path.join(dir, 'x'));
	for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'x', file), text);
	const box = new Sandbox(dir);
	const checkout: Checkout = { repository: box, folder: box, fromTop: rel => rel };
	const loader = new Loader();
	try {
		const said = await prepareLibrary({ id: 'a/x', name: 'x', line: '' }, checkout, loader, undefined, () => false);
		return 'refused' in said ? said.refused : 'late' in said ? 'late' : 'taken';
	} finally {
		loader.close();
	}
}

const FILL = (4 << 20) - 5000;
const fill = (unit: string, bytes = FILL): string => unit.repeat(Math.floor(bytes / unit.length));
const each = (count: number, text: (i: number) => string): Record<string, string> => Object.fromEntries(Array.from({ length: count }, (_, i) => [`x${i}.glsl`, text(i)]));
const FUNCTION = 'float a(float b){return b;}\n';
const HOSTILE: Record<string, Record<string, string>> = {
	parentheses: { 'x.glsl': `float a = ${fill('(')};` },
	braces: { 'x.glsl': `void a() ${fill('{')}` },
	functions: { 'x.glsl': fill(FUNCTION) },
	'includes of itself': { 'x.glsl': fill('#include "x.glsl"\n') },
	'broken includes': { 'x.glsl': fill('#include <a\\\n') },
	'a strange demo': { 'x.glsl': 'float x;\n', 'try.frag': fill('((((#') },
	'100,000 needs': { 'x.glsl': 'float x;\n', 'shader-project.json': JSON.stringify({ libraries: Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`n${i}`, `a/n${i}@1`])) }) },
	'every file includes every other': each(190, i => Array.from({ length: 190 }, (_, j) => j === i ? '' : `#include "x${j}.glsl"\n`).join('')),
	'many files': each(190, () => fill(FUNCTION, 20_000)),
	'a large text in each': { 'big.inc': FUNCTION.repeat(36_000), ...each(3, () => '#include "big.inc"\n') },
	'many includes in each': { 'e.inc': '\n', ...each(3, () => '#include "e.inc"\n'.repeat(200)) },
	'includes below includes': { ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`l${i}.inc`, i === 11 ? '\n' : `#include "l${i + 1}.inc"\n`.repeat(3)])), ...each(3, () => '#include "l0.inc"\n') },
};
test('hostile files get an answer, and a short one', { concurrency: 4 }, async t => {
	await Promise.all(Object.entries(HOSTILE).map(([name, files]) => t.test(name, async () => {
		const said = await check(files);
		assert.ok(said.length < 1000, said.slice(0, 1000));
	})));
});

test('an author with libraries alone is in the list, and their commit is taken over', async () => {
	const files = { LICENSE: MIT, 'README.md': '# Mine\n\n## Libraries\n- [noise](noise/) Smooth noise\n', 'noise/noise.glsl': NOISE };
	const world = new World();
	world.commit('anna/s', files);
	const bench = new Bench([['anna', 'https://git.test/anna/s']]);
	const first = await bench.run();
	assert.deepEqual([first.authors.anna, first.problems, first.refused, first.entries], ['built', [], [], []]);
	assert.equal(library(first, 'anna/noise').version, 1);
	const second = await bench.run();
	assert.equal(second.authors.anna, 'same');
	assert.deepEqual(library(second, 'anna/noise'), library(first, 'anna/noise'));
	world.commit('anna/s', { 'README.md': '# Mine\n' });
	const third = await bench.run();
	assert.match(third.problems[0]?.why ?? '', /no shader and no library/);
	assert.ok(has(third, 'anna/noise'), 'a README that lists nothing keeps what there was');
});
