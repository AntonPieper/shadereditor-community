// A shader that the build cannot draw in time is taken with the picture its README shows, if that is good and its
// programs are built. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Chrome, Timeout } from '../build/chrome.ts';
import type { PageApi } from '../build/drawing.ts';
import { Bench, entryOf, good, idsOf, MIT, png, readme, skip, whyRefused, World, type BenchRun, type Files } from './helpers.ts';

/** It compiles, and its first frame never comes. */
const FOREVER = 'precision mediump float;\nuniform float time;\nvoid main() { float a = 0.0; for (int i = 0; i < 2000000000; i++) { a += sin(float(i) * time); } gl_FragColor = vec4(a); }\n';
const NO_END = /^does not finish: it gives no first frame within 25 s/;

/** A shader in a folder of its own, whose README shows `picture`. */
const folder = (name: string, frag: string, picture: string | Buffer | null, shown = 'p.png'): Files => ({
	[`${name}/main.frag`]: frag,
	[`${name}/README.md`]: `# ${name}\n\n![What it looks like](${shown})\n`,
	...picture === null ? {} : { [`${name}/${shown}`]: picture },
});

const list = (...names: string[]): string => readme([['x', names.map(name => [name, `${name}/`])]]);

/** One author for each shader, so that no author's shaders stop the next. */
async function buildEach(shaders: Record<string, Files>, options: { chrome?: Chrome } = {}): Promise<BenchRun> {
	const world = new World();
	for (const [name, files] of Object.entries(shaders)) world.commit(`${name}/s`, { LICENSE: MIT, 'README.md': list(name), ...files });
	const bench = new Bench(Object.keys(shaders).map(name => [name, `https://git.test/${name}/s`]));
	return bench.run({ building: 25000, ...options });
}

const site = (run: BenchRun, rel: string): Buffer => fs.readFileSync(path.join(run.out, rel));

/** The size of a WebP of the site, as Chrome writes it: lossy, with alpha or not. */
function webpSize(bytes: Buffer): [number, number] {
	assert.equal(bytes.toString('latin1', 8, 12), 'WEBP');
	return bytes.toString('latin1', 12, 16) === 'VP8X'
		? [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]
		: [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}

test('a shader that never gives a frame: with a good picture, a broken one, a huge one, none', { skip }, async () => {
	const broken = Buffer.concat([png(300, 300).subarray(0, 33), Buffer.from('no picture at all')]);
	const huge = png(300, 300);
	huge.writeUInt32BE(20000, 16);
	huge.writeUInt32BE(20000, 20);
	const run = await buildEach({
		Good: folder('Good', FOREVER, png(400, 500)),
		Broken: folder('Broken', FOREVER, broken),
		Huge: folder('Huge', FOREVER, huge),
		Small: folder('Small', FOREVER, png(100, 300)),
		Text: folder('Text', FOREVER, '<svg/>', 'p.svg'),
		Missing: folder('Missing', FOREVER, null),
		Away: folder('Away', FOREVER, null, 'https://example.test/p.png'),
		None: { 'None/main.frag': FOREVER },
	});

	assert.deepEqual(idsOf(run), ['Good/Good']);
	const entry = entryOf(run, 'Good/Good');
	assert.deepEqual(webpSize(site(run, entry.picture)), [270, 600]);
	assert.deepEqual(webpSize(site(run, entry.square)), [144, 144]);
	assert.ok(entry.run && site(run, entry.run).length, 'it runs in a browser like any other');
	assert.equal(run.ownPictures.length, 1);
	assert.match(run.ownPictures[0]?.why ?? '', /Good\/Good: .*made from Good\/p\.png/);

	const why = (name: string): string => whyRefused(run, `${name}/${name}`) ?? '';
	for (const name of ['Broken', 'Huge', 'Small', 'Text', 'Missing', 'Away', 'None']) assert.match(why(name), NO_END, name);
	assert.match(why('Broken'), /Broken\/p\.png: it cannot be decoded/);
	assert.match(why('Huge'), /20000x20000, more than the limit/);
	assert.match(why('Small'), /100x300, smaller than 144x144/);
	assert.match(why('Text'), /not a PNG, JPEG or WebP/);
	assert.match(why('Missing'), /there is no such file/);
	assert.match(why('Away'), /does not lie in the shader's folder/);
	assert.match(why('None'), /taken with a picture of yours: .*README\.md, as !\[\]\(picture\.png\)/);
	assert.ok(why('None').length < 500, 'a comment repeats all of it');
});

test('the build draws its own picture whenever it can, and a shader that does not compile is refused as before', { skip }, async () => {
	const run = await buildEach({
		Drawn: folder('Drawn', good(1), png(400, 500)),
		Wrong: folder('Wrong', 'void main() { broken }', png(400, 500)),
	});
	assert.deepEqual(idsOf(run), ['Drawn/Drawn']);
	assert.equal(run.ownPictures.length, 0);
	assert.match(whyRefused(run, 'Wrong/Wrong') ?? '', /^does not compile: Wrong\/main\.frag:1/);
});

/** A Chrome whose first frame never comes, whatever the shader is. */
class SlowChrome extends Chrome {
	override async call<Name extends keyof PageApi>(name: Name, request?: Parameters<PageApi[Name]>[0]): Promise<Awaited<ReturnType<PageApi[Name]>>> {
		if (name === 'open') throw new Timeout('it gives no first frame within 25 s');
		return super.call(name, request);
	}
}

test('what was never drawn still has to compile', { skip }, async () => {
	const run = await buildEach({
		Wrong: folder('Wrong', 'precision mediump float;\nvoid main() {\n\tgl_FragColor = vec4(undefinedvar);\n}\n', png(400, 500)),
		Fine: folder('Fine', good(1), png(400, 500)),
	}, { chrome: new SlowChrome({ building: 25000 }) });
	assert.deepEqual(idsOf(run), ['Fine/Fine']);
	assert.match(whyRefused(run, 'Wrong/Wrong') ?? '', /^does not compile: Wrong\/main\.frag:3: .*undefinedvar/);
});
