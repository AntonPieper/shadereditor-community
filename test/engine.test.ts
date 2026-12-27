// What the app's engine draws on the build's page of what a browser does in its own way: a library, a pass with its own
// vertex shader, and a shader that makes or hears sound. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { Chrome } from '../build/chrome.ts';
import { Browser } from '../build/devtools.ts';
import type { Refused } from '../build/drawing.ts';
import { Loader } from '../build/loader.ts';
import { loadShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { skip, tmp } from './helpers.ts';

const loader = new Loader();
const chrome = new Chrome();
/** Reads the pictures. */
let browser: Browser;
before(async () => {
	if (!skip) browser = await Browser.launch({});
});
after(() => {
	loader.close();
	chrome.close();
	if (!skip) browser.kill();
});

/** The brightness, 0 to 1, of the shader's picture at each of these seconds. */
async function brightnessOf(files: Record<string, string>, ...seconds: number[]): Promise<number[]> {
	const dir = tmp('community-engine-');
	for (const [rel, text] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
		fs.writeFileSync(path.join(dir, rel), text);
	}
	const shader = await loadShader(loader, new Sandbox(dir), 'main.frag');
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	const brightness: number[] = [];
	for (const at of seconds) {
		const opened: object | Refused = await chrome.call('open', { job: shader.job, at, rate: 10, latest: 25_000, script: null, sizes: [[32, 32]] });
		const result: { pictures: string[] } | Refused = 'refusals' in opened ? opened as Refused : await chrome.call('pictures');
		if ('refusals' in result) assert.fail(result.refusals.join('\n'));
		brightness.push(await browser.evaluate<number>(`(async () => {
			const context = new OffscreenCanvas(32, 32).getContext('2d');
			context.drawImage(await createImageBitmap(await (await fetch('data:image/webp;base64,${result.pictures[0]}')).blob()), 0, 0);
			return context.getImageData(16, 16, 1, 1).data[0] / 255;
		})()`));
	}
	return brightness;
}

const grey = (value: string): string => `void main() { gl_FragColor = vec4(vec3(${value}), 1.0); }\n`;
const near = (actual: number | undefined, expected: number): void => assert.ok(Math.abs((actual ?? NaN) - expected) < 0.02, `${actual} is not ${expected}`);

test('a library and a control draw', { skip }, async () => {
	const [first] = await brightnessOf({
		'main.frag': `precision mediump float;\n#include <half/half.glsl>\n#pragma se control min=0 max=1\nconst float more = 0.25;\n${grey('half_() + more')}`,
		'lib/half/half.glsl': 'float half_() { return 0.5; }\n',
	}, 0);
	near(first, 0.75);
});

test('a pass draws what its own vertex shader says, copies and blending too', { skip }, async () => {
	// Two copies of a triangle over the whole target, each a quarter, added.
	const [first] = await brightnessOf({
		'main.frag': '#version 300 es\nprecision mediump float;\nout vec4 colour;\nvoid main() { colour = vec4(vec3(0.25), 1.0); }\n',
		'main.vert': '#version 300 es\n#pragma se draw triangles vertices=3 copies=2 blend=add\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }\n',
	}, 0);
	near(first, 0.5);
});

test('a shader with a sound draws: its sample goes on with the time, and the sound it reads is silence', { skip }, async () => {
	const head = 'precision highp float;\nprecision highp int;\n#pragma se sound "tone.frag"\nuniform int soundSample;\nuniform int soundRate;\nuniform highp sampler2D rawSound;\n';
	const tone = 'precision highp float;\nvoid main() { gl_FragColor = vec4(1.0); }\n';
	const brightness = await brightnessOf({ 'main.frag': head + grey('float(soundSample) / float(soundRate) + texture2D(rawSound, vec2(0.5)).r'), 'tone.frag': tone }, 0, 0.5, 1);
	near(brightness[0], 0);
	near(brightness[1], 0.5);
	near(brightness[2], 1);
});

test('a shader of 1.00 with a loop that WebGL refuses draws', { skip }, async () => {
	const [first] = await brightnessOf({ 'main.frag': 'precision mediump float;\nvoid main() { float i = 0.0; while (i < 0.5) i += 0.25; gl_FragColor = vec4(vec3(i), 1.0); }\n' }, 0);
	near(first, 0.5);
});
