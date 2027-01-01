// A shader that reads OpenEXR files: the app's own reader has them in the page too, and their numbers come as they are.
// The files of test/exr/ were written by the app (Exr.java); floats-zip.exr is floats.exr packed as other programs do. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { DIST } from '../build/app.ts';
import { Browser } from '../build/devtools.ts';
import { Loader } from '../build/loader.ts';
import { loadShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { serve, type Server } from './browser.ts';
import { skip, tmp } from './helpers.ts';

const loader = new Loader();
let server: Server;
let browser: Browser;
/** The file of the app's engine. */
let module: string;
before(async () => {
	if (skip) return;
	const root = tmp('community-exr-site-');
	fs.cpSync(path.join(DIST, 'gallery'), root, { recursive: true });
	module = fs.readdirSync(root).find(name => /^engine-/.test(name))!;
	fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>exr</title>');
	server = await serve(root);
	browser = await Browser.launch({ hosts: ', EXCLUDE 127.0.0.1' });
	await browser.open(server.url);
});
after(async () => {
	loader.close();
	if (skip) return;
	browser.kill();
	await server.close();
});

const exr = (name: string): Buffer => fs.readFileSync(path.join(import.meta.dirname, 'exr', name));
const head = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp usampler2D;\nout vec4 c;\n';

async function load(main: string, files: Record<string, Buffer>) {
	const dir = tmp('community-exr-');
	for (const [rel, content] of Object.entries({ ...files, 'main.frag': head + main })) fs.writeFileSync(path.join(dir, rel), content);
	return loadShader(loader, new Sandbox(dir), 'main.frag');
}

/** The first frame, 32 x 32, at these pixels, counted from the bottom left as gl_FragCoord is; or why there is none. */
async function pixels(main: string, files: Record<string, Buffer>, places: [x: number, y: number][], made = (job: string): string => job): Promise<number[][] | string[]> {
	const shader = await load(main, files);
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	return browser.evaluate<number[][] | string[]>(`(async () => {
		const { Engine, CannotOpen } = await import('./engine.js');
		const app = await import('./${module}');
		try {
			const engine = await Engine.open(document.createElement('canvas'), ${made(JSON.stringify(shader.job))}, app,
				{ size: [32, 32], now: () => 0, wallClock: () => 0, isLive: false, keepsFrame: true });
			const all = engine.read();
			engine.close();
			return ${JSON.stringify(places)}.map(([x, y]) => [...all.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 3)]);
		} catch (thrown) {
			if (thrown instanceof CannotOpen) return thrown.refusals;
			throw thrown;
		}
	})()`);
}

// 4 x 3 texels of four floats, the lowest row first: 1000.5 (x + 1), -0.001 (y + 1), x + 10 y + 0.25, 1e20.
const floats = `#pragma se input "floats.exr"
uniform highp sampler2D numbers;
void main() {
	vec4 n = texelFetch(numbers, ivec2(gl_FragCoord.xy) / ivec2(8, 11), 0);
	c = vec4(n.r / 100.05, n.g * -20000.0, n.b * 4.0 + (n.a == 1e20 ? 0.0 : 100.0), 255.0) / 255.0;
}
`;

test('32-bit floats, far above 1 and below 0, are what the file holds, each at its place', { skip }, async () => {
	for (const file of ['floats.exr', 'floats-zip.exr']) assert.deepEqual(await pixels(floats, { 'floats.exr': exr(file) }, [[0, 0], [31, 0], [12, 15], [3, 31], [31, 31]]), [
		[10, 20, 1],
		[40, 20, 13],
		[20, 40, 45],
		[10, 60, 81],
		[40, 60, 93],
	], file);
});

// 4 x 2 texels of one half float: 0 1 2 3, above them 4 5 6 7.
test('half floats are filtered', { skip }, async () => {
	assert.deepEqual(await pixels(`#pragma se input "halves.exr" filter=linear
uniform sampler2D numbers;
void main() { c = vec4(vec3(texture(numbers, vec2(gl_FragCoord.x < 16.0 ? 0.25 : 0.75, 0.5)).r * 10.0 / 255.0), 1.0); }
`, { 'halves.exr': exr('halves.exr') }, [[0, 0], [31, 31]]), [[25, 25, 25], [45, 45, 45]]);
});

// 3 x 2 texels of one whole number: 1 0x10001 0x7fffffff, above them 0x80000001 0xfffffffe 0xffffffff.
test('whole numbers of 32 bits keep each bit', { skip }, async () => {
	assert.deepEqual(await pixels(`#pragma se input "whole.exr"
uniform usampler2D numbers;
void main() {
	uint n = texelFetch(numbers, ivec2(gl_FragCoord.xy) / ivec2(11, 16), 0).r;
	c = vec4(n >> 24, (n >> 16) & 255u, n & 255u, 255u) / 255.0;
}
`, { 'whole.exr': exr('whole.exr') }, [[0, 0], [12, 0], [31, 0], [0, 31], [12, 31], [31, 31]]), [[0, 0, 1], [0, 1, 1], [127, 255, 255], [128, 0, 1], [255, 255, 254], [255, 255, 255]]);
});

test('an output begins as the numbers of a file', { skip }, async () => {
	assert.deepEqual(await pixels('#pragma se input "state.frag"\nuniform highp sampler2D state;\nvoid main() { c = vec4(texelFetch(state, ivec2(3, 2), 0).r / 100.05 / 255.0); }\n', {
		'floats.exr': exr('floats.exr'),
		'state.frag': Buffer.from('#version 300 es\nprecision highp float;\n#pragma se pass size=4x3\n#pragma se output format=rgba32f initial="floats.exr"\n#pragma se input self frame=previous\nuniform highp sampler2D old;\nout vec4 next;\nvoid main() { next = texelFetch(old, ivec2(gl_FragCoord.xy), 0); }\n'),
	}, [[5, 5]]), [[40, 40, 40]]);
});

test('a plan made before inputs had a format is drawn as before', { skip }, async () => {
	let taken = 0;
	assert.deepEqual(await pixels('#pragma se input "ten.frag"\nuniform sampler2D ten;\nvoid main() { c = texelFetch(ten, ivec2(0), 0); }\n', {
		'ten.frag': Buffer.from('#version 300 es\nprecision highp float;\nout vec4 c;\nvoid main() { c = vec4(10.0, 20.0, 30.0, 255.0) / 255.0; }\n'),
	}, [[5, 5]], job => JSON.stringify(JSON.parse(job, (key, value) => {
		if (key === 'source' && value && 'format' in value) {
			delete value.format;
			++taken;
		}
		return value;
	}))), [[10, 20, 30]]);
	assert.equal(taken, 1);
});

test('what the app refuses of such a file is refused in its words', { skip }, async () => {
	const errorsOf = async (main: string, file: Buffer): Promise<string[] | undefined> =>
		(await load(main, { 'floats.exr': file })).errors?.map(({ file: at, line, message }) => `${at}:${line} ${message}`);
	assert.deepEqual(await errorsOf(floats.replace('.exr"', '.exr" filter=linear'), exr('floats.exr')), ['main.frag:6 numbers reads floats.exr, with a linear filter, which 32-bit floats do not allow, read it with filter=nearest']);
	assert.deepEqual(await errorsOf(floats, exr('floats.exr').subarray(0, 100)), ['main.frag:6 floats.exr is not a whole OpenEXR file: it is cut off or damaged']);
	// Its head is whole: what follows is read where it is drawn.
	assert.deepEqual(await pixels(floats, { 'floats.exr': exr('floats.exr').subarray(0, 500) }, []), ['main.frag:6: floats.exr is not a whole OpenEXR file: it is cut off or damaged']);
});
