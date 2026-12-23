// What the app's engine draws on the build's page of what a browser does in its own way: a library, a pass with its own
// vertex shader, and a shader that makes or hears sound. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { Chrome } from '../build/chrome.ts';
import { Loader } from '../build/loader.ts';
import { loadShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { skip, tmp } from './helpers.ts';

const loader = new Loader();
const chrome = new Chrome();
after(() => {
	loader.close();
	chrome.close();
});

/** The mean brightness of each frame of the first second, ten a second. */
async function brightnessOf(files: Record<string, string>): Promise<number[]> {
	const dir = tmp('community-engine-');
	for (const [rel, text] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
		fs.writeFileSync(path.join(dir, rel), text);
	}
	const shader = await loadShader(loader, new Sandbox(dir), 'main.frag');
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	const result = await chrome.call('check', { job: shader.job, size: [32, 32], rate: 10, seconds: 1, script: null });
	if ('refusals' in result) assert.fail(result.refusals.join('\n'));
	return result.stats.map(([, brightness]) => brightness);
}

const grey = (value: string): string => `void main() { gl_FragColor = vec4(vec3(${value}), 1.0); }\n`;
const near = (actual: number | undefined, expected: number): void => assert.ok(Math.abs((actual ?? NaN) - expected) < 0.02, `${actual} is not ${expected}`);

test('a library and a control draw', { skip }, async () => {
	const [first] = await brightnessOf({
		'main.frag': `precision mediump float;\n#include <half/half.glsl>\n#pragma se control min=0 max=1\nconst float more = 0.25;\n${grey('half_() + more')}`,
		'lib/half/half.glsl': 'float half_() { return 0.5; }\n',
	});
	near(first, 0.75);
});

test('a pass draws what its own vertex shader says, copies and blending too', { skip }, async () => {
	// Two copies of a triangle over the whole target, each a quarter, added.
	const [first] = await brightnessOf({
		'main.frag': '#version 300 es\nprecision mediump float;\nout vec4 colour;\nvoid main() { colour = vec4(vec3(0.25), 1.0); }\n',
		'main.vert': '#version 300 es\n#pragma se draw triangles vertices=3 copies=2 blend=add\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }\n',
	});
	near(first, 0.5);
});

test('a shader with a sound draws: its sample goes on with the time, and the sound it reads is silence', { skip }, async () => {
	const head = 'precision highp float;\nprecision highp int;\n#pragma se sound "tone.frag"\nuniform int soundSample;\nuniform int soundRate;\n#pragma se input sound\nuniform highp sampler2D heard;\n';
	const tone = 'precision highp float;\nvoid main() { gl_FragColor = vec4(1.0); }\n';
	const brightness = await brightnessOf({ 'main.frag': head + grey('float(soundSample) / float(soundRate) + texture2D(heard, vec2(0.5)).r'), 'tone.frag': tone });
	near(brightness[0], 0);
	near(brightness[5], 0.5);
	near(brightness[10], 1);
});
