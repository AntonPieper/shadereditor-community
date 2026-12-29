// A picture that stands is not drawn again, until something it reads changes. The app's engine finds out with queries
// of the GPU, which here are WebGL 2's. Needs a Chrome (set CHROME).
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
	const root = tmp('community-rest-site-');
	fs.cpSync(path.join(DIST, 'gallery'), root, { recursive: true });
	module = fs.readdirSync(root).find(name => /^engine-/.test(name))!;
	fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>rest</title>');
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

const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
const shows = head + '#pragma se input "past.frag"\nuniform sampler2D past;\nuniform vec2 resolution;\nout vec4 c;\nvoid main() { c = texture(past, gl_FragCoord.xy / resolution); }\n';
/** A pass with a past: white under a finger, and elsewhere what `step` makes of the picture before, `o`. */
const past = (step: string): string => `${head}#pragma se input self frame=previous
uniform sampler2D old;
uniform vec2 touch;
uniform int pointerCount;
out vec4 c;
void main() { vec4 o = texelFetch(old, ivec2(gl_FragCoord.xy), 0); c = pointerCount > 0 && distance(gl_FragCoord.xy, touch) < 8.0 ? vec4(1.0) : ${step}; }
`;

/**
 * Draw until the picture rests, and again after each of `after`. For each time: whether it came to rest, and how many
 * of the next hundred frames of the screen the shader drew.
 */
async function drawn(files: Record<string, string>, ...after: string[]): Promise<[rested: boolean, later: number][]> {
	const dir = tmp('community-rest-');
	for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, rel), text);
	const shader = await loadShader(loader, new Sandbox(dir), 'main.frag');
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	return browser.evaluate<[boolean, number][]>(`(async () => {
		const { Engine } = await import('./engine.js');
		const app = await import('./${module}');
		let now = 0;
		const engine = await Engine.open(document.createElement('canvas'), ${JSON.stringify(shader.job)}, app.default ?? app,
			{ size: [32, 32], now: () => now, wallClock: () => Date.now(), isLive: false });
		const frame = async () => {
			now += 1000 / 60;
			const drew = engine.frame();
			// The answer of a query comes in a later task.
			await new Promise(resolve => setTimeout(resolve));
			return drew;
		};
		const counts = [];
		for (const wake of [() => {}, ${after.map(code => `engine => { ${code} }`).join(', ')}]) {
			wake(engine);
			// While it is not at rest every frame is drawn; the first one that is not says it is.
			let rested = false;
			for (let i = 0; i < 2000 && !rested; i++) rested = !await frame();
			let later = 0;
			for (let i = 0; i < 100; i++) later += await frame();
			counts.push([rested, later]);
		}
		engine.close();
		return counts;
	})()`);
}

const FINGER = 'engine.touch(0, [16, 16, 1], []); engine.touch(1, [16, 16, 1], []);';

test('a faded picture rests; a touch, a restart, a new size and coming back wake it', { skip }, async () => {
	// Each throws when the next frame is not drawn.
	const wakes = [FINGER, 'engine.restart();', 'engine.resize([48, 48]);', 'engine.rest(); engine.resume();']
		.map(wake => `${wake} now += 1000 / 60; if (!engine.frame()) throw new Error('not woken');`);
	const counts = await drawn({ 'main.frag': shows, 'past.frag': past('vec4(max(o.rgb - 5.0 / 255.0, 0.0), 1.0)') }, ...wakes);
	assert.deepEqual(counts, Array(1 + wakes.length).fill([true, 0]));
});

test('a picture that changes in every frame never rests', { skip }, async () => {
	assert.deepEqual(await drawn({ 'main.frag': shows, 'past.frag': past('vec4(1.0 - o.rgb, 1.0)') }), [[false, 100]]);
});
