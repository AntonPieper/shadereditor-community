// A world larger than the screen (`world=`), and a loop that a pass says the turns of (`turns=`). Both are the app's
// engine's: it reads what a pass said a few frames late, here with WebGL 2's fences. Needs a Chrome (set CHROME).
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
	const root = tmp('community-world-site-');
	fs.cpSync(path.join(DIST, 'gallery'), root, { recursive: true });
	module = fs.readdirSync(root).find(name => /^engine-/.test(name))!;
	fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>world</title>');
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

/** The pixel at 4, 4 from the top left of a 32 x 32 picture, after each of so many frames. */
async function pixels(files: Record<string, string>, frames: number): Promise<number[][]> {
	const dir = tmp('community-world-');
	for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, rel), head + text);
	const shader = await loadShader(loader, new Sandbox(dir), 'main.frag');
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	return browser.evaluate<number[][]>(`(async () => {
		const { Engine } = await import('./engine.js');
		const app = await import('./${module}');
		let now = 0;
		const canvas = document.createElement('canvas');
		const engine = await Engine.open(canvas, ${JSON.stringify(shader.job)}, app.default ?? app,
			{ size: [32, 32], now: () => now, wallClock: () => Date.now(), isLive: false });
		const context = new OffscreenCanvas(32, 32).getContext('2d', { willReadFrequently: true });
		const seen = [];
		for (let i = 0; i < ${frames}; i++) {
			now += 1000 / 60;
			// A frame that is not drawn leaves the picture as it was.
			if (engine.frame()) context.drawImage(canvas, 0, 0);
			seen.push([...context.getImageData(4, 4, 1, 1).data]);
			// The answer of a fence comes in a later task.
			await new Promise(resolve => setTimeout(resolve, 2));
		}
		engine.close();
		return seen;
	})()`);
}

// Red and green say where in the world a pixel is, blue how often it was drawn since it was new land.
const land = '#pragma se pass size="main.frag"\nuniform ivec2 windowOrigin;\nout vec4 c;\nvoid main() { c = vec4((vec2(gl_FragCoord.xy) - 0.5 + vec2(windowOrigin)) / 255.0, 0.0, 1.0); }\n';
const world = `#pragma se pass size=32x32 world=128x128 window="eye.frag"
#pragma se output format=rgba32f initial="land.frag" keep=yes
#pragma se input self frame=previous
uniform sampler2D old;
out vec4 c;
void main() { c = texelFetch(old, ivec2(gl_FragCoord.xy), 0) + vec4(0.0, 0.0, 1.0 / 255.0, 0.0); }
`;
const eye = '#pragma se pass size=1x1\nuniform int frame;\nout uvec2 wish;\nvoid main() { wish = frame >= 20 && frame < 40 ? uvec2(64u, 0u) : uvec2(0u); }\n';

test('a window moves in its world: new land is what initial= says, and what was left is there again', { skip }, async () => {
	const seen = await pixels({ 'main.frag': world, 'land.frag': land, 'eye.frag': eye }, 60);
	// Pixel 4, 4 from the top left is x 4, y 27.
	const there = seen.findIndex(([red]) => red === 68);
	assert.ok(there >= 20 && there < 30, `the window moved in frame ${there}: ${JSON.stringify(seen.map(([r]) => r))}`);
	const back = seen.findIndex(([red], i) => i > there && red === 4);
	assert.ok(back > there, `the window came back: ${JSON.stringify(seen.map(([r]) => r))}`);
	assert.deepEqual([seen[there - 1]![1], seen[there]![1]], [27, 27]);
	// New land is as initial= made it, drawn once; what comes back goes on from when it was left.
	assert.equal(seen[there]![2], 1);
	assert.equal(seen[back]![2], seen[there - 1]![2]! + 1);
});

const shows = '#pragma se input "sum.frag"\nuniform sampler2D sum;\nout vec4 c;\nvoid main() { c = texelFetch(sum, ivec2(0), 0); }\n';
const sum = `#pragma se loop 8 turns="count.frag"
#pragma se input self frame=previous
uniform sampler2D old;
out vec4 c;
void main() { c = vec4(texelFetch(old, ivec2(0), 0).r + 1.0 / 255.0, 0.0, 0.0, 1.0); }
`;

test('a loop makes the turns a pass says, 0 too', { skip }, async () => {
	for (const turns of [0, 1, 5]) {
		const seen = await pixels({ 'main.frag': shows, 'sum.frag': sum, 'count.frag': `#pragma se pass size=1x1\nout uint n;\nvoid main() { n = ${turns}u; }\n` }, 30);
		// The first frames make the most, until the number is there.
		assert.equal(seen[29]![0]! - seen[19]![0]!, 10 * turns, `${turns}: ${JSON.stringify(seen.map(([r]) => r))}`);
	}
});
