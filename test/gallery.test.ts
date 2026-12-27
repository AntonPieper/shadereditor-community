// The pages, in a browser: what they show of the data, how they treat strangers' words and code,
// and that a shader runs there as the build drew it. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { RunFile } from '../format/run.ts';
import { shaderPage } from '../format/addresses.ts';
import type { Entry, Index, ListPage, MovedIds, SearchFile } from '../format/site.ts';
import { GROUPS } from '../build/groups.ts';
import { writeLists } from '../build/lists.ts';
import { Previous, Site } from '../build/site.ts';
import { KEEP_UNIFORMS, serve, Tab, type Hold, type Server, type TabOptions } from './browser.ts';
import { APP } from '../pages/src/open-in-app.ts';
import { Bench, entryOf, good, MIT, present, read, readme, SITE, skip, tmp, withPages, World, type Files } from './helpers.ts';

const REPOSITORY = 'https://git.test/list/community';

const README = readme([['Mine', [
	['Good', 'Good.frag', 'A good one'],
	['Multi', 'Multi/', 'Two passes & a "trail"'],
	['Touchy', 'Touchy.frag', 'Follows the finger'],
	['Café', 'Tilt.frag', 'Leans'],
	['Lens', 'Camera.frag', 'Looks'],
]]]);

/** Reads the camera, and the two uniforms which say how its picture lies on the surface. */
const CAMERA = `#extension GL_OES_EGL_image_external : require
precision mediump float;
uniform samplerExternalOES cameraBack; uniform mat2 cameraOrientation; uniform vec2 cameraAddent; uniform vec2 resolution;
void main() { gl_FragColor = vec4(texture2D(cameraBack, gl_FragCoord.xy / resolution * cameraOrientation + cameraAddent).rgb, 1.0); }
`;

const ANNA: Files = {
	LICENSE: MIT,
	'README.md': README,
	'Good.frag': good(1),
	// Three passes drawn by three rules: half the size, its own last frame, and what is current.
	'Multi/main.frag': `precision mediump float;
#pragma se input "trail.frag"
uniform sampler2D trail;
#pragma se input "wave.frag" filter=linear
uniform sampler2D wave;
uniform vec2 resolution;
void main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(texture2D(trail, uv).r, texture2D(wave, uv).gb, 1.0); }
`,
	'Multi/wave.frag': `precision mediump float;
#pragma se pass scale=0.5
uniform vec2 resolution; uniform float time;
void main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(0.0, 0.5 + 0.5 * sin(uv.y * 6.0 + time), uv.x, 1.0); }
`,
	'Multi/trail.frag': `precision mediump float;
uniform sampler2D backbuffer; uniform vec2 resolution; uniform float time;
void main() { vec2 uv = gl_FragCoord.xy / resolution; float now = step(abs(uv.y - fract(time * 0.2)), 0.1); gl_FragColor = vec4(max(now, texture2D(backbuffer, uv).r - 0.008), 0.0, 0.0, 1.0); }
`,
	'Touchy.frag': `precision mediump float;
uniform vec2 resolution; uniform vec2 touch;
void main() { gl_FragColor = vec4(touch / resolution, gl_FragCoord.y / resolution.y, 1.0); }
`,
	'Camera.frag': CAMERA,
	'Tilt.frag': `precision mediump float;
uniform vec2 resolution; uniform vec3 gravity; uniform vec3 magnetic;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, gravity.y / 10.0 + magnetic.y / 100.0, 1.0); }
`,
};

/** No uniforms of the app, though every object has something of these names. */
const INHERITED_NAMES = `precision mediump float;
uniform float toString; uniform vec2 constructor;
void main() { gl_FragColor = vec4(constructor, toString, 1.0); }
`;

/** Red is painted in its first frame and kept by its own history alone. */
const KEEPS = `precision mediump float;
uniform sampler2D backbuffer; uniform vec2 resolution; uniform int frame; uniform float time;
void main() { gl_FragColor = vec4(frame == 0 ? 1.0 : texture2D(backbuffer, gl_FragCoord.xy / resolution).r, fract(time), 0.0, 1.0); }
`;

/** In the page: resolves with the size of the canvas once the player knows of a new size of the stage, before any frame. */
const RESIZED = `new Promise(resolve => {
	let told = 0;
	new ResizeObserver((_, observer) => {
		if (++told === 1) { window.isWatching(); return; }
		observer.disconnect();
		resolve([document.querySelector('canvas').width, document.querySelector('canvas').height]);
	}).observe(document.querySelector('.stage'));
})`;

/** In the page: the red of the middle of the canvas, read in the same task as the frame before it. */
const FRAME_AND_RED = `test.frame(16).then(() => {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const context = canvas.getContext('2d');
	const shown = document.querySelector('canvas');
	context.drawImage(shown, shown.width / 2, shown.height / 2, 1, 1, 0, 0, 1, 1);
	return [shown.width, shown.height, context.getImageData(0, 0, 1, 1).data[0]];
})`;

const CANVAS = `document.querySelector('canvas')`;
const IS_STILL = `document.querySelector('.stage').dataset.state === 'still'`;

/** In the page: `contexts` has every WebGL 2 context it made. */
const KEEP_CONTEXTS = `window.contexts = [];
{
	const { getContext } = HTMLCanvasElement.prototype;
	HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
		const context = getContext.call(this, kind, ...args);
		if (kind === 'webgl2') contexts.push(context);
		return context;
	};
}`;
const ALL_LOST = 'contexts.every(context => context.isContextLost())';

/** In the page: while the tab's storage has a `refusal`, there is no WebGL 2 context, and the browser says that. */
const REFUSES = `{
	const { getContext } = HTMLCanvasElement.prototype;
	HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
		const statusMessage = sessionStorage.getItem('refusal');
		if (kind !== 'webgl2' || statusMessage === null) return getContext.call(this, kind, ...args);
		this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror', { statusMessage }));
		return null;
	};
}`;

interface VisitOptions extends TabOptions {
	/** The address, from the top of the site. */
	at?: string;
	hold?: Hold;
}

type Visit = (tab: Tab, server: Server) => Promise<void>;

/** A visit to the site in `dir`; everything is closed whatever happens, and nothing may have broken the page's own policy. */
async function visit(dir: string, { at = '', hold, ...options }: VisitOptions, during: Visit): Promise<void> {
	const server = await serve(dir, hold);
	try {
		const tab = await Tab.open(server.url, at, options);
		try {
			await tab.shown();
			await during(tab, server);
			assert.deepEqual(await tab.evaluate('broken'), []);
		} finally {
			tab.close();
		}
	} finally {
		await server.close();
	}
}

/** A copy of a site in which the JSON file `rel` is changed. */
function changed<T>(dir: string, rel: string, change: (file: T) => void): string {
	const copy = path.join(tmp('community-copy-'), 'site');
	fs.cpSync(dir, copy, { recursive: true });
	const file = path.join(copy, rel);
	const json = read<T>(file);
	change(json);
	fs.writeFileSync(file, JSON.stringify(json));
	return copy;
}

/** A copy of the data in which a shader says something else wherever it is listed, and the first heading too. */
function withShader(dir: string, id: string, change: Partial<Entry>, heading?: string): string {
	const alter = (shaders: Entry[]): void => {
		for (const shader of shaders) if (shader.id === id) Object.assign(shader, change);
	};
	const copy = changed<Index>(dir, 'index.json', index => {
		for (const pick of index.picks) alter(pick.shaders);
		if (heading !== undefined) present(index.picks[0]).heading = heading;
	});
	for (const name of fs.readdirSync(path.join(copy, 'lists'))) {
		const file = path.join(copy, 'lists', name);
		const list = read<ListPage>(file);
		alter(list.shaders);
		fs.writeFileSync(file, JSON.stringify(list));
	}
	return copy;
}

/** In the page, before it is left: keeps what is left of its shader when the page has put it away. */
const KEEP_LEFT = `addEventListener('pagehide', () => sessionStorage.setItem('left', JSON.stringify([contexts.length, ${ALL_LOST}, test.pending()])))`;

test('the pages of a site built from repositories', { skip }, async t => {
	const world = new World();
	world.commit('anna/s', ANNA);
	const bench = new Bench([['anna', 'https://git.test/anna/s']]);
	const run = await bench.run({ repository: REPOSITORY });
	const data = run.out;
	const site = withPages(data);
	const runOf = (id: string): string => present(entryOf(run, id).run);
	const withSource = (source: string): string => changed<RunFile>(site, runOf('anna/Good'), job => { present(job.plan.programs[0]).lines = source.split('\n'); });
	/** As `withSource`, of a text with a `backbuffer`: the plan says who reads it, as that of Multi's trail does. */
	const withKeeps = (source: string): string => {
		interface Pass { inputs: { uniform: string; source: { pass: number } }[]; history: boolean }
		const passesOf = (job: RunFile): Pass[] => (job.plan as unknown as { passes: Pass[] }).passes;
		const keeps = present(passesOf(read<RunFile>(path.join(site, runOf('anna/Multi')))).flatMap(pass => pass.inputs).find(input => input.uniform === 'backbuffer'));
		return changed<RunFile>(site, runOf('anna/Good'), job => {
			present(job.plan.programs[0]).lines = source.split('\n');
			const pass = present(passesOf(job)[0]);
			pass.inputs = [{ ...keeps, source: { ...keeps.source, pass: 0 } }];
			pass.history = true;
		});
	};
	assert.deepEqual(run.refused, []);

	await t.test('it opens at the picks, lists only what holds something, and loads no more than that', () => visit(site, {}, async (tab, server) => {
		assert.deepEqual(await tab.texts('main h2'), ['Mine']);
		assert.deepEqual(await tab.texts('.entry span'), ['Good']);
		assert.deepEqual(await tab.texts('.entry p'), ['A good one', 'anna'], 'no count that is 0');
		assert.deepEqual(await tab.texts('header nav a'), ['Picks', 'New', 'Touch', 'Tilt', 'Camera', 'Multipass']);
		assert.equal(await tab.evaluate(`document.querySelector('.add').href`), `${REPOSITORY}#add-your-shaders`);
		const scripts = server.asked.filter(rel => rel.endsWith('.js') && !rel.startsWith('_astro/'));
		assert.deepEqual(scripts, [], 'neither the player nor the engine is loaded yet');
		for (const rel of ['search.json', runOf('anna/Good')]) assert.ok(!server.asked.includes(rel), `${rel} is not loaded yet`);
		await tab.tap('header nav a[href$="/new/"]');
		await tab.arrive('new/');
		const listed = read<ListPage>(path.join(site, 'lists/new-1.json')).shaders;
		assert.deepEqual(await tab.texts('.entry span'), listed.map(entry => entry.name), 'the list says what the index says');
	}));

	await t.test('the app is offered to an Android phone only', async () => {
		const as = (agent: string): string => `Object.defineProperty(navigator, 'userAgent', { get: () => ${JSON.stringify(agent)} });`;
		const shown = `!document.querySelector('.open-app').hidden`;
		for (const [agent, offered] of [
			['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36', true],
			['Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0', true],
			['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', false],
			['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', false],
		] as const) {
			await visit(site, { at: 'shaders/anna/Good/', before: as(agent) }, async tab => {
				assert.equal(await tab.evaluate(shown), offered, agent);
			});
		}
		// Where the app was not there the browser comes back to the page with a fragment, and the page says so, once.
		await visit(site, { at: 'shaders/anna/Good/#no-app' }, async tab => {
			assert.equal(await tab.text('[role=status]'), 'The ShaderEditor test build is not on this phone. Get it here.');
			assert.equal(await tab.evaluate(`document.querySelector('[role=status] a').href`), 'https://github.com/AntonPieper/ShaderEditor/releases');
			assert.equal(await tab.evaluate('location.hash'), '', 'the next visit of the page has none');
			assert.equal(await tab.evaluate(`!!document.querySelector('.actions a[download]')`), true);
		});
		// A page that is open when the app is not there: the browser only adds the fragment, and nothing loads again.
		const leaves = `navigation.addEventListener('navigate', event => { if (event.destination.url.startsWith('https://github.com/')) { window.left = event.destination.url; event.preventDefault(); } });`;
		await visit(site, { at: 'shaders/anna/Good/', before: leaves }, async tab => {
			assert.equal(await tab.text('[role=status]'), '');
			// The page's own listener was there first, so when this one is told the page has answered.
			await tab.evaluate(`new Promise(done => { addEventListener('hashchange', () => done(true), { once: true }); location.hash = 'no-app'; })`);
			assert.match(await tab.text('[role=status]'), /not on this phone/);
			assert.equal(await tab.evaluate('location.hash'), '', 'the next visit of the page has none');
			await tab.tap('[role=status] a');
			assert.equal(await tab.evaluate('window.left'), 'https://github.com/AntonPieper/ShaderEditor/releases', 'the link leads there');
		});
		await visit(site, { at: 'shaders/anna/Good/' }, async tab => {
			assert.doesNotMatch(await tab.text('[role=status]'), /not on this phone/);
		});
		await visit(site, { at: 'shaders/anna/Good/' }, async tab => {
			assert.equal(await tab.evaluate(`!!document.querySelector('.actions a[download]') && !document.querySelector('.actions a[download]').hidden`), true, 'the download is there whoever looks');
		});
	});

	await t.test('a search finds words of the name, the sentence and the author, and says when there is nothing', () => visit(site, {}, async (tab, server) => {
		const steps = await tab.evaluate<number>('history.length');
		for (const words of ['c', 'ca', 'caf', 'cafe']) await tab.search(words);
		assert.deepEqual(await tab.texts('.entry span'), ['Café'], 'with or without accents');
		assert.equal(await tab.evaluate('location.search'), '?q=cafe');
		assert.equal(await tab.evaluate('history.length'), steps + 1, 'one step of the history, however long it was typed');
		assert.equal(await tab.evaluate(`(document.querySelector('.found a').focus(), document.activeElement.closest('.found') !== null)`), true, 'the keyboard reaches a result');
		await tab.search('anna/');
		assert.notEqual(await tab.evaluate(`document.querySelectorAll('.found .entry').length`), 0, 'the beginning of an id');
		await tab.search('ANNA two');
		assert.deepEqual(await tab.texts('.entry span'), ['Multi']);
		await tab.search('waterfall');
		assert.match(await tab.text('h1'), /Nothing found for “waterfall”/);
		assert.equal(server.asked.filter(rel => rel === 'search.json').length, 1, 'read once');
		await tab.evaluate('void history.back()');
		await tab.until(`document.body.dataset.view === 'picks'`);
		assert.deepEqual(await tab.texts('main h2'), ['Mine'], 'the page is there again');
		assert.equal(await tab.evaluate('location.href'), server.url);
		assert.equal(await tab.evaluate(`document.querySelector('header nav [aria-current]').textContent`), 'Picks');
		await tab.evaluate('void history.forward()');
		await tab.until(`document.body.dataset.view === 'search' && !document.querySelector('main[aria-busy]')`);
		assert.match(await tab.text('h1'), /Nothing found for “waterfall”/);
		await tab.go('search/?q=ANNA%20two');
		assert.deepEqual(await tab.texts('.entry span'), ['Multi'], 'its address is a page of its own');
		await tab.tap('.entry img');
		await tab.arrive('shaders/anna/Multi/');
		assert.equal(await tab.running(), true);
		assert.equal(await tab.text('.back'), 'Back to the search');
	}));

	await t.test('a search that did not load says so, and is tried again', () => {
		let failures = 1;
		const hold: Hold = rel => rel !== 'search.json' || failures-- <= 0;
		return visit(site, { hold }, async tab => {
			await tab.search('cafe');
			assert.equal(await tab.text('h1'), 'This did not load');
			await tab.evaluate(`document.querySelector('.message button').click()`);
			await tab.shown();
			assert.deepEqual(await tab.texts('.entry span'), ['Café']);
		});
	});

	await t.test('a shader runs as the build drew it, at the same moment', () => visit(site, { width: 1280, at: 'shaders/anna/Multi/' }, async tab => {
		assert.equal(await tab.run(), true);
		/** How far the canvas is from the build's picture after one more frame: mean difference of a channel, 0..255. */
		const away = (ms: number) => tab.evaluate<number>(`(async () => {
			const picture = document.querySelector('.stage img');
			await picture.decode();
			await test.frame(${ms});
			const pixelsOf = image => {
				const canvas = document.createElement('canvas');
				canvas.width = 270;
				canvas.height = 600;
				const context = canvas.getContext('2d');
				context.drawImage(image, 0, 0, 270, 600);
				return context.getImageData(0, 0, 270, 600).data;
			};
			const here = pixelsOf(${CANVAS});
			const there = pixelsOf(picture);
			let sum = 0;
			for (let i = 0; i < here.length; i++) sum += Math.abs(here[i] - there[i]);
			return sum / (here.length * 3 / 4);
		})()`);
		const early = await away(1000 / 30);
		for (let frame = 2; frame < 90; frame++) await tab.frame(1000 / 30);
		const there = await away(1000 / 30);
		assert.ok(there < 4, `at 3 s it is ${there} away`);
		assert.ok(early > 4 * there, `and the measure tells another moment: ${early}`);
	}));

	await t.test('a tap in a list opens the shader and runs it; an address alone does not, nor a tap where motion is unwanted', async () => {
		const hasPlayer = (server: Server): boolean => server.asked.includes('player.js');
		await visit(site, {}, async (tab, server) => {
			await tab.tap('.entry a');
			await tab.arrive('shaders/anna/Good/');
			assert.equal(await tab.running(), true);
			assert.ok(server.asked.includes(runOf('anna/Good')));
			assert.ok(hasPlayer(server));
			assert.equal(await tab.text('.back'), 'Back to Picks');
			await tab.tap('.back');
			await tab.arrive('');
			assert.equal(await tab.evaluate(`document.querySelector(':focus-visible')`), null, 'no ring after a tap');
			assert.equal(await tab.evaluate('navigation.canGoForward'), true, 'it is the way back, not another step');
			await tab.evaluate('void history.forward()');
			await tab.arrive('shaders/anna/Good/');
			assert.equal(await tab.evaluate(IS_STILL), true, 'only a tap runs it');
			await tab.go('');
			await tab.evaluate(`const link = document.querySelector('.entry a'); link.focus(); link.click()`);   // as the keyboard does it: Chrome may keep the page, with its focus, for the way back
			await tab.arrive('shaders/anna/Good/');
			await tab.running();
			await tab.tap('.back');
			await tab.arrive('');
			assert.equal(await tab.evaluate('document.activeElement.textContent'), 'Good', 'the keyboard goes on where it was');
		});
		const engineAsked = Promise.withResolvers<void>();
		const hold: Hold = rel => { if (/^engine-/.test(rel)) engineAsked.resolve(); };
		await visit(site, { hold, at: 'shaders/anna/Good/' }, async (tab, server) => {
			await engineAsked.promise;   // what runs a shader is on its way while the picture is looked at
			assert.equal(await tab.evaluate(IS_STILL), true);
			assert.ok(!server.asked.includes(runOf('anna/Good')), 'and the shader itself is not');
			assert.equal(await tab.evaluate(`document.querySelector('.actions a[download]').pathname`), `/community/${entryOf(run, 'anna/Good').zip.url}`);
		});
		await visit(site, { reduced: true }, async tab => {
			await tab.tap('.entry a');
			await tab.arrive('shaders/anna/Good/');
			assert.equal(await tab.evaluate(IS_STILL), true);
			assert.equal(await tab.run(), true, 'Run is the person\'s own tap');
		});
	});

	await t.test('shaders started and left one after the other: one canvas at most, every context let go', () => visit(site, { before: KEEP_CONTEXTS }, async tab => {
		const names = ['Multi', 'Good', 'Touchy', 'Multi', 'Tilt', 'Good'];
		for (const [place, name] of names.entries()) {
			await tab.go(`shaders/anna/${name}/`);
			assert.equal(await tab.run(), true, name);
			assert.equal(await tab.evaluate(`document.querySelectorAll('canvas').length`), 1);
			await tab.evaluate(KEEP_LEFT);
			const next = names[place + 1];
			await tab.go(next ? `shaders/anna/${next}/` : 'new/');
			assert.deepEqual(await tab.evaluate(`JSON.parse(sessionStorage.getItem('left'))`), [1, true, 0], `nothing is left of ${name}, and no frame is asked for`);
		}
	}));

	await t.test('Run pressed in the old view while the new one is loading leaves nothing running', async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const hold: Hold = rel => {
			if (rel !== 'search.json') return;
			asked.resolve();
			return release.promise;
		};
		await visit(site, { hold, at: 'shaders/anna/Good/', before: KEEP_CONTEXTS }, async tab => {
			await tab.type('multi');
			await asked.promise;
			assert.equal(await tab.run(), true, 'the old view still answers');
			release.resolve();
			await tab.shown();
			assert.equal(await tab.text('h1'), '“multi”');
			assert.equal(await tab.frame(16), 0, 'it was stopped with its view');
			assert.equal(await tab.evaluate('contexts.length'), 1);
			assert.equal(await tab.evaluate(ALL_LOST), true);
			await tab.evaluate('void history.back()');
			await tab.until(`document.querySelector('.stage')`);
			assert.equal(await tab.evaluate(IS_STILL), true);
			assert.equal(await tab.run(), true, 'and can be run again');
		});
	});

	await t.test('a slow GPU gets fewer pixels; one that never finishes gets the picture and a sentence', () => visit(site, { at: 'shaders/anna/Good/' }, async tab => {
		const pixels = () => tab.evaluate<number>(`${CANVAS}.width * ${CANVAS}.height`);
		assert.equal(await tab.run(), true);
		const full = await pixels();
		await tab.evaluate(`document.querySelector('.actions button').click()`);
		await tab.evaluate(`void (test.slow = pixels => pixels > ${full / 3} ? 4 : 0)`);
		assert.equal(await tab.run(), true);
		const less = await pixels();
		assert.ok(less <= full / 3 && less > full / 8, `${less} of ${full}`);
		await tab.evaluate(`void (test.slow = pixels => pixels > ${full / 7} ? 8 : 0)`);   // it becomes slower while it runs
		for (let frame = 0; frame < 90; frame++) await tab.frame(1000 / 60);
		assert.ok(await pixels() <= full / 7, 'it follows');
		await tab.evaluate('void (test.slow = () => Infinity)');
		for (let frame = 0; frame < 5; frame++) await tab.frame(600);
		assert.match(await tab.text('[role=status]'), /too heavy for this device/);
		assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
	}));

	await t.test('the time a program takes to be built is none of the shader\'s; a frame that never ends still is', () => visit(site, { at: 'shaders/anna/Good/' }, async tab => {
		// Three seconds and more, at 60 frames of the screen a second.
		await tab.evaluate('void (test.build = 200)');
		assert.equal(await tab.run(), true);
		await tab.evaluate(`document.querySelector('.actions button').click()`);
		await tab.evaluate('void (test.slow = () => Infinity)');
		assert.match(String(await tab.run()), /too heavy for this device/);
	}));

	await t.test('a GPU that leaves the screen without frames: a timer ends the shader, and its context only once the GPU is free', () => visit(site, { at: 'shaders/anna/Good/', before: KEEP_CONTEXTS }, async tab => {
		const beats = async (count: number): Promise<void> => { for (let beat = 0; beat < count; beat++) await tab.evaluate('test.beat()'); };
		await tab.evaluate('void (test.build = 200)');
		await tab.evaluate(`document.querySelector('.run').click()`);
		await tab.until(CANVAS);
		for (let frame = 0; frame < 20; frame++) await tab.frame(1000 / 60);
		await beats(10);
		assert.equal(await tab.evaluate(IS_STILL), false, 'it is being built');
		assert.equal(await tab.running(), true);
		await beats(10);
		assert.equal(await tab.evaluate(IS_STILL), false, 'its frames are done');
		await tab.evaluate('void (test.slow = () => Infinity)');
		await tab.frame(1000 / 60);
		await beats(4);
		assert.equal(await tab.evaluate(IS_STILL), false, 'not two seconds yet');
		await beats(1);
		assert.match(await tab.text('[role=status]'), /too heavy for this device/);
		assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
		await beats(2);
		assert.equal(await tab.evaluate(ALL_LOST), false, 'to end it would hold the page up');
		await tab.evaluate('void (test.slow = null)');
		assert.equal(await tab.evaluate('test.beat()'), 0);
		assert.equal(await tab.evaluate(ALL_LOST), true);
		// The same for Stop, pressed before that.
		assert.equal(await tab.run(), true);
		await tab.evaluate('void (test.slow = () => Infinity)');
		await tab.frame(1000 / 60);
		await beats(2);
		await tab.evaluate(`document.querySelector('.actions button').click()`);
		assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
		assert.equal(await tab.evaluate(ALL_LOST), false);
	}));

	await t.test('a page that was held up for long: that time is not the shader\'s', () => visit(site, { at: 'shaders/anna/Good/' }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.evaluate('void (test.slow = () => 4)');
		await tab.frame(1000 / 60);
		await tab.frame(9000);
		assert.equal(await tab.running(), true);
		for (let frame = 0; frame < 20; frame++) await tab.frame(1000 / 60);
		assert.equal(await tab.running(), true);
	}));

	await t.test('Stop while the GPU builds the programs: the page is free at once, and the context ends once they are built', () => visit(site, { at: 'shaders/anna/Good/', before: KEEP_CONTEXTS }, async tab => {
		await tab.evaluate('void (test.build = 200)');
		await tab.evaluate(`document.querySelector('.run').click()`);
		await tab.until(CANVAS);
		for (let frame = 0; frame < 20; frame++) await tab.frame(1000 / 60);
		await tab.evaluate(`document.querySelector('.actions button').click()`);
		assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
		assert.equal(await tab.evaluate('test.beat()'), 1);
		assert.equal(await tab.evaluate(ALL_LOST), false, 'to end it would hold the page up');
		for (let frame = 0; frame < 200; frame++) await tab.frame(1000 / 60);
		assert.equal(await tab.evaluate('test.beat()'), 0);
		assert.equal(await tab.evaluate(ALL_LOST), true);
	}));

	await t.test('another size: the picture stays until the frame that is drawn at it, and the shader goes on', () => visit(withKeeps(KEEPS), { at: 'shaders/anna/Good/', before: KEEP_UNIFORMS }, async tab => {
		const all = (name: string) => tab.evaluate<number[]>(`given.filter(([name]) => name === '${name}').map(([, [value]]) => value)`);
		const goesOn = async (from: number): Promise<void> => {
			for (const name of ['frame', 'time']) {
				const values = (await all(name)).slice(from);
				assert.ok(values.length > 1 && values.every((value, i) => i === 0 || value > present(values[i - 1])), `${name}: ${values.join()}`);
			}
		};
		assert.equal(await tab.run(), true);
		await tab.frame(16);
		// What it was tried with before it began is not asked about.
		const begun = (await all('frame')).lastIndexOf(0);
		const before = await tab.evaluate<[number, number]>(`[${CANVAS}.width, ${CANVAS}.height]`);

		await tab.evaluate(`new Promise(resolve => { window.isWatching = resolve; window.resized = ${RESIZED}; })`);
		await tab.call('Emulation.setDeviceMetricsOverride', { width: 360, height: 700, deviceScaleFactor: 1, mobile: true });
		assert.deepEqual(await tab.evaluate('resized'), before, 'not emptied between two frames');
		const [width, height, red] = await tab.evaluate<[number, number, number]>(FRAME_AND_RED);
		assert.notDeepEqual([width, height], before);
		assert.equal(red, 255, 'drawn in the frame that has the new size, from the history of the old one');
		await goesOn(begun);

		// A slow device gets fewer pixels, and the shader is not told.
		await tab.evaluate(`void (test.slow = pixels => pixels > ${width * height / 3} ? 8 : 0)`);
		for (let frame = 0; frame < 90; frame++) await tab.frame(16);
		const [fewer, , still] = await tab.evaluate<[number, number, number]>(FRAME_AND_RED);
		assert.ok(fewer < width, `${fewer} of ${width}`);
		assert.equal(still, 255);
		await goesOn(begun);
	}));

	await t.test('a shader that this device cannot draw larger leaves the picture and one sentence', () => {
		// The trial begins at a sixteenth of the pixels, which fit.
		const before = `{
			const { getParameter } = WebGL2RenderingContext.prototype;
			WebGL2RenderingContext.prototype.getParameter = function (name) { return name === this.MAX_TEXTURE_SIZE ? 256 : getParameter.call(this, name); };
		}`;
		return visit(site, { at: 'shaders/anna/Good/', before: KEEP_CONTEXTS + before }, async tab => {
			assert.match(String(await tab.run()), /cannot draw it as large/);
			assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS} && ${ALL_LOST}`), true);
		});
	});

	await t.test('a shader drawn for another engine has its page and its picture, and no Run', () => {
		const older = changed<{ version: number; plan?: unknown }>(data, runOf('anna/Multi'), file => {
			file.version = 1;
			delete file.plan;
		});
		return visit(withPages(older), { at: 'shaders/anna/Multi/' }, async tab => {
			assert.equal(await tab.evaluate(`document.querySelector('.stage img').decode().then(() => true)`), true);
			assert.equal(await tab.evaluate(`document.querySelector('.run').checkVisibility()`), false);
			assert.match(await tab.text('[role=status]'), /cannot run on this page yet/);
			await tab.go('shaders/anna/Good/');
			assert.equal(await tab.run(), true, 'the others run');
		});
	});

	await t.test('a lost context or code that does not compile leaves the picture and one sentence', async () => {
		await visit(site, { at: 'shaders/anna/Good/' }, async tab => {
			assert.equal(await tab.run(), true);
			await tab.evaluate(`${CANVAS}.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`);
			await tab.until(IS_STILL);
			assert.match(await tab.text('[role=status]'), /graphics driver gave up/);
			assert.equal(await tab.run(), true, 'it can be run again');
		});
		await visit(withSource('void main() { nonsense }'), { at: 'shaders/anna/Good/' }, async tab => {
			assert.match(String(await tab.run()), /does not run on this device/);
			assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
		});
	});

	await t.test('a browser that stopped 3D graphics is not said to have none, and the shader runs once it allows it', () => visit(site, { at: 'shaders/anna/Good/', before: REFUSES }, async tab => {
		const refuse = (said: string): Promise<unknown> => tab.evaluate(`sessionStorage.setItem('refusal', ${JSON.stringify(said)})`);
		const allow = (): Promise<unknown> => tab.evaluate(`sessionStorage.removeItem('refusal')`);
		await refuse('');
		assert.match(String(await tab.run()), /it has no WebGL 2/, 'it never had one, and says nothing else');
		await refuse('Web page caused context loss and was blocked');
		assert.match(String(await tab.run()), /stopped 3D graphics/, 'the browser says why');
		await allow();
		assert.equal(await tab.run(), true);
		await tab.evaluate(`document.querySelector('.stop').click()`);
		await refuse('');
		assert.match(String(await tab.run()), /stopped 3D graphics/, 'it had one');
		await tab.go('shaders/anna/Multi/');
		assert.match(String(await tab.run()), /stopped 3D graphics/, 'another page of the site had one');
		await allow();
		assert.equal(await tab.run(), true);
	}));

	await t.test('a context lost during a frame is not a size this device cannot draw', () => {
		// As Chrome does after a hang: a target of a new size is unsupported, and the context is lost only a task later.
		const before = `{
			const { checkFramebufferStatus } = WebGL2RenderingContext.prototype;
			WebGL2RenderingContext.prototype.checkFramebufferStatus = function (target) {
				if (!window.isLosing) return checkFramebufferStatus.call(this, target);
				const loser = this.getExtension('WEBGL_lose_context');
				setTimeout(() => loser.loseContext());
				return this.FRAMEBUFFER_UNSUPPORTED;
			};
		}`;
		return visit(site, { at: 'shaders/anna/Multi/', before }, async tab => {
			assert.equal(await tab.run(), true);
			await tab.evaluate(`window.isLosing = true; document.querySelector('.stage').style.width = '200px'`);
			for (let frame = 0; frame < 10 && !await tab.evaluate(IS_STILL); frame++) await tab.frame(16);
			await tab.until(IS_STILL);
			assert.match(await tab.text('[role=status]'), /graphics driver gave up/);
		});
	});

	await t.test('what runs a shader is built only after the page has shown that it began, and not at all if stopped before', async () => {
		await visit(site, { at: 'shaders/anna/Good/', before: KEEP_CONTEXTS }, async tab => {
			await tab.tap('.run');
			await tab.until(`${CANVAS}`);
			assert.deepEqual(await tab.evaluate(`[contexts.length, document.querySelector('.sign').textContent]`), [0, 'Preparing the shader']);
			await tab.evaluate(`dispatchEvent(new PageTransitionEvent('pagehide'))`);
			await tab.frame(16);
			await tab.frame(16);
			assert.equal(await tab.evaluate(`contexts.length`), 0);
			assert.equal(await tab.run(), true);
		});
	});

	await t.test('Stop while a browser makes the programs: the page hears it, and nothing is drawn or kept any more', async () => {
		// A browser that says when a program is made, and never is done. `asked`: how often it was asked.
		const never = `${KEEP_CONTEXTS}
window.asked = 0;
window.drawn = 0;
window.wake = () => {};
{
	const gl = WebGL2RenderingContext.prototype;
	const { getSupportedExtensions, getProgramParameter, drawArrays } = gl;
	gl.getSupportedExtensions = function () { return [...getSupportedExtensions.call(this) ?? [], 'KHR_parallel_shader_compile']; };
	gl.getProgramParameter = function (program, name) {
		if (name !== 0x91B1) return getProgramParameter.call(this, program, name);
		asked++;
		wake();
		return false;
	};
	gl.drawArrays = function (...args) { drawn++; drawArrays.apply(this, args); };
}
window.askedAgain = times => new Promise(resolve => {
	const until = asked + times;
	wake = () => { if (asked >= until) resolve(true); };
});`;
		await visit(site, { at: 'shaders/anna/Good/', before: never }, async tab => {
			await tab.tap('.run');
			await tab.until(CANVAS);
			const isAsked = tab.evaluate('askedAgain(3)');
			await tab.frame(16);
			await isAsked;
			await tab.evaluate(`void (window.isLeft = new Promise(resolve => ${CANVAS}.addEventListener('webglcontextlost', () => resolve('let go'))))`);
			await tab.evaluate(`document.querySelector('.actions button').click()`);
			assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
			assert.equal(await tab.evaluate(`Promise.race([isLeft, askedAgain(20).then(() => 'still asks')])`), 'let go');
			assert.deepEqual(await tab.evaluate(`[contexts.length, ${ALL_LOST}, drawn]`), [1, true, 0]);
		});
	});

	await t.test('a player that did not load is asked for again, whichever of its files failed', async () => {
		const failed = new Set<string>();
		const hold: Hold = rel => {
			if (!rel.endsWith('.js') || rel.startsWith('_astro/') || failed.has(rel)) return;
			failed.add(rel);
			return false;
		};
		// Who saves data gets nothing before Run.
		const before = `Object.defineProperty(navigator, 'connection', { value: { saveData: true } });`;
		await visit(site, { hold, before, at: 'shaders/anna/Good/' }, async tab => {
			assert.deepEqual([...failed], []);
			assert.match(String(await tab.run()), /could not be loaded\. Check your connection/);
			assert.equal(await tab.run(), true, 'the next try has them all');
			const scripts = fs.readdirSync(site, { recursive: true, encoding: 'utf8' }).filter(rel => rel.endsWith('.js') && !rel.startsWith('_astro/') && !rel.startsWith('sources/'));   // the sources load when a shader needs them
			assert.deepEqual([...failed].sort(), scripts.sort());
		});
	});

	await t.test('a hidden page draws nothing, and its time does not pass', () => visit(site, { at: 'shaders/anna/Good/', before: KEEP_UNIFORMS }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.frame(100);
		const hide = (isHidden: boolean) => tab.evaluate(`
			Object.defineProperty(document, 'hidden', { configurable: true, value: ${isHidden} });
			void document.dispatchEvent(new Event('visibilitychange'));
		`);
		await hide(true);
		assert.equal(await tab.frame(60000), 0);
		await hide(false);
		await tab.frame(100);
		await tab.frame(100);
		const time = await tab.evaluate<number>(`given.findLast(([name]) => name === 'time')[1][0]`);
		assert.ok(time > 0.15 && time < 0.35, `${time}`);
	}));

	await t.test('the finger is the shader\'s touch', () => visit(site, { at: 'shaders/anna/Touchy/' }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.evaluate('scrollTo(0, 0)');
		const [left, top, width, height] = await tab.evaluate<[number, number, number, number]>(`(box => [box.x, box.y, box.width, box.height])(${CANVAS}.getBoundingClientRect())`);
		await tab.mouse('mousePressed', left + width * 0.25, top + height * 0.5);
		await tab.mouse('mouseMoved', left + width * 0.75, top + height * 0.2);
		const [red, green] = await tab.evaluate<[number, number]>(`test.frame(16).then(() => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 1;
			const context = canvas.getContext('2d');
			context.drawImage(${CANVAS}, 0, 0, 1, 1);
			return [...context.getImageData(0, 0, 1, 1).data];
		})`);
		assert.ok(Math.abs(red / 255 - 0.75) < 0.02 && Math.abs(green / 255 - 0.8) < 0.02, `${red}, ${green}`);
	}));

	await t.test('a touch is the shader\'s alone, so that the browser holds nothing back for a gesture', () => visit(site, { at: 'shaders/anna/Touchy/' }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.evaluate(`scrollTo(0, 0); addEventListener('touchstart', event => { window.taken = event.defaultPrevented; }, { once: true, passive: true })`);
		const [x, y] = await tab.evaluate<[number, number]>(`(box => [box.x + box.width / 2, box.y + box.height / 2])(${CANVAS}.getBoundingClientRect())`);
		await tab.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
		await tab.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		assert.equal(await tab.evaluate('window.taken'), true);
	}));

	await t.test('the camera fills the screen and is cropped, not stretched', async () => {
		for (const width of [412, 1280]) await visit(site, { width, height: 500, at: 'shaders/anna/Camera/', before: KEEP_UNIFORMS }, async tab => {
			assert.equal(await tab.run(), true);
			const uniform = (name: string) => tab.evaluate<number[]>(`given.findLast(([name]) => name === '${name}')[1]`);
			const [x = 0, , , y = 0] = await uniform('cameraOrientation');
			const [left = 0, bottom = 0] = await uniform('cameraAddent');
			const [surfaceWidth, surfaceHeight] = await tab.evaluate<[number, number]>(`[${CANVAS}.width, ${CANVAS}.height]`);
			// Camera pixels to one of the screen. The app has the top row of the camera first, so up is below zero.
			const across = x * 480 / surfaceWidth;
			const up = -y * 640 / surfaceHeight;
			assert.ok(Math.abs(across / up - 1) < 1e-6, `${across} and ${up}`);
			assert.equal(Math.max(x, -y), 1);
			assert.ok(Math.abs(left * 2 + x - 1) < 1e-6 && Math.abs(bottom * 2 + y - 1) < 1e-6, 'in the middle');
		});
	});

	await t.test('a uniform may have a name that every JavaScript object has', () => visit(withSource(INHERITED_NAMES), { at: 'shaders/anna/Good/' }, async tab => {
		assert.equal(await tab.run(), true);
		assert.equal(await tab.frame(16), 1, 'it is drawn, and asks for the next frame');
	}));

	await t.test('what needs a phone says so', () => visit(site, { at: 'shaders/anna/Tilt/' }, async tab => {
		assert.match(await tab.text('.about'), /On the phone it feels the magnetic field of the earth\. Here it is drawn with that of central Europe\./);
	}));

	await t.test('hostile words stay text, and only https leads out', async () => {
		const evil = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>';
		const bad = withPages(withShader(data, 'anna/Good', {
			name: evil,
			line: evil,
			author: evil,
			repository: 'javascript:window.hit=1',
			talk: 'http://git.test/1',
			comments: 2,
			licenceText: 'https://elsewhere.test/x',
			zip: { url: 'https://elsewhere.test/x.zip', bytes: 1, sha256: '' },
		}, evil));
		await visit(bad, {}, async tab => {
			assert.equal(await tab.text('h2'), evil);
			assert.equal(await tab.text('.entry span'), evil);
			await tab.tap('.entry a');
			await tab.arrive('shaders/anna/Good/');
			await tab.running();
			assert.equal(await tab.text('h1'), evil);
			assert.equal(await tab.evaluate('document.title'), `${evil} · Community shaders`);
			assert.equal(await tab.evaluate(`document.querySelectorAll('main script, main img[src$=x]').length`), 0);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
			const here = 'location.protocol + location.host';
			assert.deepEqual(await tab.evaluate(`[...document.querySelectorAll('main a:not(.open-app)')].map(a => a.protocol + a.host).filter(there => there !== ${here})`), []);
			// The one address that is no https names this site and no other, and the app's package.
			assert.equal(await tab.evaluate(`document.querySelector('.open-app').href.startsWith(${JSON.stringify(`intent://${new URL(SITE).host}/community/shaders/anna/Good/#Intent;scheme=https;package=${APP};`)})`), true);
		});
		const search = changed<SearchFile>(site, 'search.json', file => { file.shaders = [['anna/Good', evil, evil, evil, 'https://elsewhere.test/x.webp']]; });
		await visit(search, { at: 'search/?q=onerror' }, async tab => {
			assert.equal(await tab.text('.entry span'), evil);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
		});
	});

	await t.test('where to like and comment is linked before anybody did', async () => {
		const asks = (comments: number, text: string) => visit(withPages(withShader(data, 'anna/Good', { talk: 'https://talk.test/1', dislikes: 7, comments })), { at: 'shaders/anna/Good/' }, async tab => {
			assert.equal(await tab.text('a[href="https://talk.test/1"]'), text);
			assert.doesNotMatch(await tab.text('main'), /dislike|7/);
		});
		await asks(0, 'Like or comment');
		await asks(2, '2 comments');
	});

	await t.test('an index of another version is not guessed at: no pages are made', () => {
		const newer = changed<{ version: number }>(data, 'index.json', index => { index.version = 2; });
		assert.throws(() => withPages(newer), /newer form \(2\)/);
	});

	await t.test('a page says what it shows without a script, and to whoever shows a link to it', () => {
		const html = fs.readFileSync(path.join(site, shaderPage('anna/Multi'), 'index.html'), 'utf8');
		const { picture, zip, licenceText } = entryOf(run, 'anna/Multi');
		const pageAddress = SITE + shaderPage('anna/Multi');
		for (const part of [
			'<h1 tabindex="-1">Multi</h1>',
			'Two passes &#38; a &#34;trail&#34;',
			`src="/community/${picture}"`,
			`href="/community/${zip.url}"`,
			`href="/community/${licenceText}"`,
			'href="https://git.test/anna/s"',
			'<meta property="og:title" content="Multi">',
			'<meta property="og:description" content="Two passes &#38; a &#34;trail&#34;">',
			`<meta property="og:image" content="${SITE}${picture}">`,
			`<link rel="canonical" href="${pageAddress}">`,
		]) assert.ok(html.replaceAll('&amp;', '&#38;').replaceAll('&quot;', '&#34;').includes(part), `${part} in ${html}`);
		assert.doesNotMatch(html, /<script(?![^>]* src=)|<style|style="/, 'nothing the policy would refuse');
	});

	await t.test('a shader\'s page leads to its author, its lists and, when the index knows it, its code', async () => {
		const links = (tab: Tab, selector: string) => tab.evaluate<string[]>(`[...document.querySelectorAll('${selector}')].map(a => a.textContent + ' ' + a.getAttribute('href'))`);
		await visit(site, { at: 'shaders/anna/Multi/' }, async tab => {
			assert.ok((await links(tab, '.about a')).includes('anna https://git.test/anna/s'));
			assert.deepEqual(await links(tab, '.groups a'), ['Multipass /community/multipass/']);
		});
		const codeAt = (code: string | null) => visit(withPages(withShader(data, 'anna/Good', { code })), { at: 'shaders/anna/Good/' }, async tab => {
			assert.deepEqual(await links(tab, '.actions .code'), code?.startsWith('https:') ? [`Code ${code}`] : []);
		});
		await codeAt('https://git.test/anna/s/blob/c/Good.frag');
		await codeAt('javascript:window.hit=1');
		await codeAt(null);
	});

	await t.test('a shader can be reported where the index says', async () => {
		const withReport = changed<Index>(data, 'index.json', index => { index.report = 'https://report.test/new?title=Report%3A%20{id}'; });
		await visit(withPages(withReport), { at: 'shaders/anna/Good/' }, async tab => {
			assert.equal(await tab.evaluate(`document.querySelector('.report a').href`), 'https://report.test/new?title=Report%3A%20anna%2FGood');
		});
		await visit(site, { at: 'shaders/anna/Good/' }, async tab => assert.deepEqual(await tab.texts('.report'), []));
	});

	await t.test('the data is in the whole site as the build wrote it', () => {
		const files = fs.readdirSync(data, { recursive: true, encoding: 'utf8' }).filter(rel => fs.statSync(path.join(data, rel)).isFile());
		assert.ok(files.length > 20);
		for (const rel of files) assert.ok(fs.readFileSync(path.join(data, rel)).equals(fs.readFileSync(path.join(site, rel))), rel);
	});

	await t.test('an old id leads to the new one, one that never was is said to be gone, and so do the addresses of before', async () => {
		world.commit('anna/s', { 'README.md': README.replace('Tilt.frag', 'Lean.frag') });
		world.rename('anna/s', 'Tilt.frag', 'Lean.frag');
		const { out } = await bench.run({ repository: REPOSITORY });
		assert.deepEqual(read<MovedIds>(path.join(out, 'moved-ids.json')).moved, { 'anna/Tilt': 'anna/Lean' });
		const moved = withPages(out);
		const leads = (at: string, to: string, title: string) => visit(moved, { at }, async tab => {
			await tab.arrive(to);
			assert.equal(await tab.text('h1'), title, at);
		});
		await leads('shaders/anna/Tilt/', 'shaders/anna/Lean/', 'Café');
		await leads('#anna/Tilt', 'shaders/anna/Lean/', 'Café');
		await leads('#anna/Never', 'shaders/anna/Never/', 'This shader is gone');
		await leads('#anna/Good', 'shaders/anna/Good/', 'Good');
		await leads('#list:touch', 'touch/', 'Touch');
		await leads('#list:new:7', 'new/7/', 'Nothing here');
		await leads('#list:by-anna', 'by/anna/', 'Shaders by anna');
		await leads('#search:cafe', 'search/?q=cafe', '“cafe”');
		// Followed from a page of the site, the old id's page is shown in a transition before it leads on: it takes part
		// in it, so that no error comes of it that the page cannot catch. The new page waits until the old one is shown.
		const shown = Promise.withResolvers<string>();
		const hold: Hold = async rel => {
			if (/\/shown-/.test(rel)) shown.resolve(rel.slice(rel.lastIndexOf('/') + 1));
			else if (rel === 'shaders/anna/Lean/index.html') await shown.promise;
		};
		const before = `addEventListener('pagereveal', event => { if (location.pathname.endsWith('/Tilt/')) fetch(event.viewTransition ? 'shown-in-transition' : 'shown-at-once'); })`;
		await visit(moved, { at: 'touch/', hold, before }, async (tab, server) => {
			await tab.evaluate(`location.href = ${JSON.stringify(server.url + 'shaders/anna/Tilt/')}`);
			await tab.arrive('shaders/anna/Lean/');
			assert.equal(await shown.promise, 'shown-in-transition');
			assert.equal(await tab.text('h1'), 'Café');
		});
	});
});

/**
 * A pass that writes two outputs, read by the name of the second; and a 32-bit float target that keeps a 3. Each is
 * blue on the right, as far as time moves the edge: a shader that reads
 * no time rests, so that the canvas, which keeps nothing once shown, would have nothing to read after another frame.
 */
const OUTPUTS: Files = {
	LICENSE: MIT,
	'README.md': readme([['Targets', [['Outputs', 'Outputs/', 'Two outputs'], ['Float', 'Float/', 'A float target']]]]),
	'Outputs/main.frag': `#version 300 es
precision highp float;
#pragma se input "split.frag" output=second
uniform sampler2D split;
uniform vec2 resolution;
uniform float time;
out vec4 color;
void main() { vec2 uv = gl_FragCoord.xy / resolution; color = vec4(texture(split, uv).rg, step(0.75 + 0.1 * sin(time), uv.x), 1.0); }
`,
	'Outputs/split.frag': `#version 300 es
precision highp float;
layout(location = 0) out vec4 first;
layout(location = 1) out vec4 second;
void main() { first = vec4(1.0, 0.0, 0.0, 1.0); second = vec4(0.0, 1.0, 0.0, 1.0); }
`,
	'Float/main.frag': `precision highp float;
#pragma se input "three.frag" filter=nearest
uniform sampler2D three;
uniform vec2 resolution;
uniform float time;
void main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(texture2D(three, uv).r / 4.0, 0.0, step(0.75 + 0.1 * sin(time), uv.x), 1.0); }
`,
	'Float/three.frag': `precision highp float;
#pragma se output format=r32f
void main() { gl_FragColor = vec4(3.0, 0.0, 0.0, 1.0); }
`,
};

/** The colour in the middle of the canvas after one more frame. */
const MIDDLE = `test.frame(16).then(() => {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = 1;
	const context = canvas.getContext('2d');
	const shown = document.querySelector('canvas');
	context.drawImage(shown, shown.width / 2, shown.height / 2, 1, 1, 0, 0, 1, 1);
	return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
})`;

test('a pass of two outputs is read by name, and a 32-bit float target keeps more than 1', { skip }, async () => {
	const world = new World();
	world.commit('bea/s', OUTPUTS);
	const bench = new Bench([['bea', 'https://git.test/bea/s']]);
	const run = await bench.run({ repository: REPOSITORY });
	assert.deepEqual(run.refused, []);
	const site = withPages(run.out);
	// Green is the second output; 3 / 4 of 255 is what a float keeps, 1 / 4 what eight bits would.
	for (const [id, colour] of [['bea/Outputs', [0, 255, 0]], ['bea/Float', [191, 0, 0]]] as const) {
		await visit(site, { at: shaderPage(id) }, async tab => {
			assert.equal(await tab.run(), true, id);
			assert.deepEqual(await tab.evaluate(MIDDLE), colour, id);
		});
	}
});

test('every id has a page at its address', { skip }, async () => {
	const names = ['100%', '%41', '%2F', 'a#b', '~25', 'Café (1)', 'x.html', 'sub', 'sub/index.html', 'sub/dir/Rain', 'index', '404', '[x]', '[...id]', 'a+b&c', `it's`, 'a  b', '日本語', '😀', '__proto__', '$&', '{id}', 'new'];
	const dir = path.join(tmp('community-names-'), 'site');
	const entries = names.map(name => madeUp(`anna/${name}`, name));
	writeLists(new Site(dir, new Previous(null)), { entries, picks: [], groups: GROUPS, moved: { 'anna/old %#': 'anna/100%', 'anna/New': 'anna/new' }, authors: ['anna'], add: null, report: null });
	await visit(withPages(dir), {}, async (tab, server) => {
		for (const name of names) {
			const answer = await fetch(server.url + shaderPage(`anna/${name}`));
			assert.equal(answer.status, 200, name);
			const address = /rel="canonical" href="([^"]+)"/.exec(await answer.text())?.[1] ?? '';
			const folders = (of: string): string[] => new URL(of).pathname.split('/').map(decodeURIComponent);
			assert.deepEqual(folders(address.replaceAll('&#38;', '&').replaceAll('&amp;', '&').replaceAll('&#39;', `'`)), folders(SITE + shaderPage(`anna/${name}`)), name);
		}
		await tab.go('new/');
		const links = await tab.evaluate<string[]>(`[...document.querySelectorAll('.entry a')].map(a => a.href)`);
		assert.deepEqual(links.sort(), names.map(name => new URL(shaderPage(`anna/${name}`), server.url).href).sort());
		await tab.go(`#${encodeURIComponent('anna/old %#')}`);
		await tab.arrive(shaderPage('anna/100%'));
	});
});

/** A shader of no repository. */
const madeUp = (id: string, name: string, more: Partial<Entry> = {}): Entry => ({
	id,
	name,
	line: 'A sentence',
	author: id.slice(0, id.indexOf('/')),
	repository: 'https://git.test/x',
	commit: 'c',
	code: null,
	entry: `${name}.frag`,
	licence: 'MIT',
	licenceText: 'licences/x.txt',
	groups: [],
	subject: null,
	folder: name,
	passes: 1,
	picture: 'pictures/x.webp',
	square: 'pictures/x-sq.webp',
	run: 'runs/x.json',
	zip: { url: 'zips/x.zip', bytes: 1, sha256: 'x' },
	likes: 0,
	dislikes: 1,
	comments: 0,
	opens: 0,
	talk: null,
	since: '2026-12-20',
	changed: '2026-12-20',
	...more,
});

test('5,000 shaders: every list opens by pages', { skip }, async () => {
	const dir = path.join(tmp('community-many-'), 'site');
	const authors = Array.from({ length: 500 }, (_, i) => `author${i}`);
	const entries = Array.from({ length: 5000 }, (_, i) => madeUp(`author${i % 500}/S ${i}`, `Shader ${i}`, { groups: GROUPS.filter((_, bit) => (i >> bit) % 2), likes: i % 2 }));
	const picks = [{ heading: 'Some', ids: entries.slice(0, 3).map(entry => entry.id) }];
	writeLists(new Site(dir, new Previous(null)), { entries, picks, groups: GROUPS, moved: {}, authors, add: null, report: null });
	const site = withPages(dir);
	await visit(site, {}, async (tab, server) => {
		assert.equal(await tab.evaluate(`document.querySelector('.add')`), null, 'no repository is known, so nothing links to one');
		const links = await tab.evaluate<string[]>(`[...document.querySelectorAll('header nav a')].map(a => a.getAttribute('href'))`);
		const lists = links.map(link => link.slice('/community/'.length)).filter(Boolean);
		assert.equal(lists.length, 1 + GROUPS.length);
		for (const list of lists) {
			const { pages } = read<ListPage>(path.join(dir, `lists/${list.slice(0, -1)}-1.json`));
			await tab.go(list);
			assert.equal((await tab.texts('.entry')).length, 50, list);
			assert.deepEqual(await tab.texts('.pages > *'), [`Page 1 of ${pages}`, 'Next']);
			await tab.go(`${list}${pages}/`);
			assert.ok((await tab.texts('.entry')).length <= 50);
			assert.deepEqual(await tab.texts('.pages > *'), ['Previous', `Page ${pages} of ${pages}`]);
		}
		assert.deepEqual(server.asked.filter(rel => rel.endsWith('.json')), [], 'a page has what it shows');
		await tab.go('new/101/');
		assert.equal(await tab.text('h1'), 'Nothing here');
		await tab.search('shader');
		assert.equal((await tab.texts('.entry')).length, 50);
		assert.equal(await tab.text('[role=status]'), '5000 shaders');
		await tab.evaluate(`document.querySelector('.message button').click()`);
		await tab.shown();
		assert.equal((await tab.texts('.entry')).length, 100, 'Show more');
	});
});
