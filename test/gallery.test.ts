// The page itself, in a browser: what it shows of the index, how it treats strangers' words and code,
// and that a shader runs there as the build drew it. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { RunFile } from '../format/run.ts';
import type { Entry, Index, ListPage, MovedIds, SearchFile } from '../format/site.ts';
import { GROUPS } from '../build/groups.ts';
import { writeLists } from '../build/lists.ts';
import { writePage } from '../build/gallery.ts';
import { Previous, Site } from '../build/site.ts';
import { serve, Tab, type Hold, type Server, type TabOptions } from './browser.ts';
import { Bench, entryOf, good, MIT, present, read, readme, skip, tmp, World, type Files } from './helpers.ts';

const REPOSITORY = 'https://git.test/list/community';

const README = readme([['Mine', [
	['Good', 'Good.frag', 'A good one'],
	['Multi', 'Multi/', 'Two passes & a "trail"'],
	['Touchy', 'Touchy.frag', 'Follows the finger'],
	['Café', 'Tilt.frag', 'Leans'],
]]]);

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
#pragma se target scale=0.5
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
	'Tilt.frag': `precision mediump float;
uniform vec2 resolution; uniform vec3 gravity;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, gravity.y / 10.0, 1.0); }
`,
};

/** Reads the camera's two uniforms, which say how its picture lies on the surface. */
const CAMERA = `precision mediump float;
uniform mat2 cameraOrientation; uniform vec2 cameraAddent;
void main() { gl_FragColor = vec4(cameraOrientation * gl_FragCoord.xy + cameraAddent, 0.0, 1.0); }
`;

/** No uniforms of the app, though every object has something of these names. */
const INHERITED_NAMES = `precision mediump float;
uniform float toString; uniform vec2 constructor;
void main() { gl_FragColor = vec4(constructor, toString, 1.0); }
`;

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

/** In the page: `given` has every value a uniform got, as [name, numbers], in order. */
const KEEP_UNIFORMS = `window.given = [];
{
	const gl = WebGL2RenderingContext.prototype;
	const names = new WeakMap();
	const { getUniformLocation } = gl;
	gl.getUniformLocation = function (program, name) {
		const location = getUniformLocation.call(this, program, name);
		if (location) names.set(location, name);
		return location;
	};
	for (const setter of ['uniform1fv', 'uniform2fv', 'uniformMatrix2fv']) {
		const set = gl[setter];
		gl[setter] = function (location, ...args) {
			given.push([names.get(location), [...args.at(-1)]]);
			set.call(this, location, ...args);
		};
	}
}`;

interface VisitOptions extends TabOptions {
	hash?: string;
	hold?: Hold;
}

type Visit = (tab: Tab, server: Server) => Promise<void>;

/** A visit to the page of `dir`; everything is closed whatever happens, and nothing may have broken the page's own policy. */
async function visit(dir: string, { hash = '', hold, ...options }: VisitOptions, during: Visit): Promise<void> {
	const server = await serve(dir, hold);
	try {
		const tab = await Tab.open(server.url + hash, options);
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

/** A copy of a site in which the first shader of the picks says something else. */
function withFirstPick(dir: string, change: Partial<Entry>, heading?: string): string {
	return changed<Index>(dir, 'index.json', index => {
		const pick = present(index.picks[0]);
		Object.assign(present(pick.shaders[0]), change);
		if (heading !== undefined) pick.heading = heading;
	});
}

test('the page of a site built from repositories', { skip }, async t => {
	const world = new World();
	world.commit('anna/s', ANNA);
	const bench = new Bench([['anna', 'https://git.test/anna/s']]);
	const run = await bench.run({ repository: REPOSITORY });
	const site = run.out;
	const runOf = (id: string): string => present(entryOf(run, id).run);
	const withSource = (source: string): string => changed<RunFile>(site, runOf('anna/Good'), job => { present(job.passes[0]).source = source; });
	assert.deepEqual(run.refused, []);

	await t.test('it opens at the picks, lists only what holds something, and loads no more than that', () => visit(site, {}, async (tab, server) => {
		assert.deepEqual(await tab.texts('main h2'), ['Mine']);
		assert.deepEqual(await tab.texts('.entry span'), ['Good']);
		assert.deepEqual(await tab.texts('.entry p'), ['A good one', 'anna'], 'no count that is 0');
		assert.deepEqual(await tab.texts('header nav a'), ['Picks', 'New', 'Touch', 'Tilt', 'Multipass']);
		assert.equal(await tab.evaluate(`document.querySelector('.add').href`), `${REPOSITORY}#add-your-shaders`);
		const scripts = server.asked.filter(rel => rel.endsWith('.js'));
		assert.deepEqual(scripts, ['gallery.js'], 'neither the player nor the engine is loaded yet');
		for (const rel of ['search.json', runOf('anna/Good')]) assert.ok(!server.asked.includes(rel), `${rel} is not loaded yet`);
		await tab.go('#list:new');
		const listed = read<ListPage>(path.join(site, 'lists/new-1.json')).shaders;
		assert.deepEqual(await tab.texts('.entry span'), listed.map(entry => entry.name), 'the list says what the index says');
	}));

	await t.test('a search finds words of the name, the sentence and the author, and says when there is nothing', () => visit(site, {}, async (tab, server) => {
		await tab.go('#search:cafe');
		assert.deepEqual(await tab.texts('.entry span'), ['Café'], 'with or without accents');
		await tab.go('#search:ANNA two');
		assert.deepEqual(await tab.texts('.entry span'), ['Multi']);
		await tab.go('#search:waterfall');
		assert.match(await tab.text('h1'), /Nothing found for “waterfall”/);
		assert.equal(server.asked.filter(rel => rel === 'search.json').length, 1, 'read once');
	}));

	await t.test('a shader runs as the build drew it, at the same moment', () => visit(site, { width: 1280, hash: '#anna/Multi' }, async tab => {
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
			assert.equal(await tab.running(), true);
			assert.equal(await tab.evaluate('location.hash'), '#anna/Good');
			assert.ok(server.asked.includes(runOf('anna/Good')));
			assert.ok(hasPlayer(server));
		});
		await visit(site, { hash: '#anna/Good' }, async (tab, server) => {
			assert.equal(await tab.evaluate(IS_STILL), true);
			assert.ok(!hasPlayer(server));
			assert.equal(await tab.evaluate(`document.querySelector('.actions a').pathname`), `/community/${entryOf(run, 'anna/Good').zip.url}`);
		});
		await visit(site, { reduced: true }, async (tab, server) => {
			await tab.tap('.entry a');
			await tab.until(`document.querySelector('.stage')`);
			await tab.shown();
			assert.equal(await tab.evaluate(IS_STILL), true);
			assert.ok(!hasPlayer(server));
			assert.equal(await tab.run(), true, 'Run is the person\'s own tap');
		});
	});

	await t.test('shaders started and left one after the other: one canvas at most, every context let go', () => visit(site, { before: KEEP_CONTEXTS }, async tab => {
		for (const name of ['Multi', 'Good', 'Touchy', 'Multi', 'Tilt', 'Good']) {
			await tab.go(`#anna/${name}`);
			assert.equal(await tab.evaluate(ALL_LOST), true, `before ${name} nothing is left`);
			assert.equal(await tab.run(), true, name);
			assert.equal(await tab.evaluate(`document.querySelectorAll('canvas').length`), 1);
		}
		await tab.go('#list:new');
		assert.equal(await tab.evaluate('contexts.length'), 6);
		assert.equal(await tab.evaluate(ALL_LOST), true);
		assert.equal(await tab.frame(16), 0, 'and no frame is asked for');
	}));

	await t.test('Run pressed in the old view while the new one is loading leaves nothing running', async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const hold: Hold = rel => {
			if (rel !== 'lists/new-1.json') return;
			asked.resolve();
			return release.promise;
		};
		await visit(site, { hold, hash: '#anna/Good', before: KEEP_CONTEXTS }, async tab => {
			await tab.evaluate(`void (location.hash = '#list:new')`);
			await asked.promise;
			assert.equal(await tab.run(), true, 'the old view still answers');
			release.resolve();
			await tab.shown();
			assert.equal(await tab.text('h1'), 'New');
			assert.equal(await tab.frame(16), 0, 'it was stopped with its view');
			assert.equal(await tab.evaluate('contexts.length'), 1);
			assert.equal(await tab.evaluate(ALL_LOST), true);
		});
	});

	await t.test('a slow GPU gets fewer pixels; one that never finishes gets the picture and a sentence', () => visit(site, { hash: '#anna/Good' }, async tab => {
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

	await t.test('a lost context or code that does not compile leaves the picture and one sentence', async () => {
		await visit(site, { hash: '#anna/Good' }, async tab => {
			assert.equal(await tab.run(), true);
			await tab.evaluate(`${CANVAS}.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`);
			await tab.until(IS_STILL);
			assert.match(await tab.text('[role=status]'), /graphics driver gave up/);
			assert.equal(await tab.run(), true, 'it can be run again');
		});
		await visit(withSource('void main() { nonsense }'), { hash: '#anna/Good' }, async tab => {
			assert.match(String(await tab.run()), /does not run on this device/);
			assert.equal(await tab.evaluate(`${IS_STILL} && !${CANVAS}`), true);
		});
	});

	await t.test('a player that did not load is asked for again, whichever of its files failed', async () => {
		const failed = new Set<string>();
		const hold: Hold = rel => {
			if (!rel.endsWith('.js') || rel === 'gallery.js' || failed.has(rel)) return;
			failed.add(rel);
			return false;
		};
		await visit(site, { hold, hash: '#anna/Good' }, async tab => {
			assert.match(String(await tab.run()), /could not be loaded\. Check your connection/);
			assert.equal(await tab.run(), true, 'the next try has them all');
			const scripts = fs.readdirSync(site, { recursive: true, encoding: 'utf8' }).filter(rel => rel.endsWith('.js') && rel !== 'gallery.js');
			assert.deepEqual([...failed].sort(), scripts.sort());
		});
	});

	await t.test('a hidden page draws nothing, and its time does not pass', () => visit(site, { hash: '#anna/Good', before: KEEP_UNIFORMS }, async tab => {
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

	await t.test('the finger is the shader\'s touch', () => visit(site, { hash: '#anna/Touchy' }, async tab => {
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

	await t.test('the camera fills the screen and is cropped, not stretched', async () => {
		const withCamera = withSource(CAMERA);
		for (const width of [412, 1280]) await visit(withCamera, { width, height: 500, hash: '#anna/Good', before: KEEP_UNIFORMS }, async tab => {
			assert.equal(await tab.run(), true);
			const uniform = (name: string) => tab.evaluate<number[]>(`given.findLast(([name]) => name === '${name}')[1]`);
			const [x = 0, , , y = 0] = await uniform('cameraOrientation');
			const [left = 0, bottom = 0] = await uniform('cameraAddent');
			const [surfaceWidth, surfaceHeight] = await tab.evaluate<[number, number]>(`[${CANVAS}.width, ${CANVAS}.height]`);
			// Camera pixels to one of the screen.
			const across = x * 480 / surfaceWidth;
			const up = y * 640 / surfaceHeight;
			assert.ok(Math.abs(across / up - 1) < 1e-6, `${across} and ${up}`);
			assert.equal(Math.max(x, y), 1);
			assert.ok(Math.abs(left * 2 + x - 1) < 1e-6 && Math.abs(bottom * 2 + y - 1) < 1e-6, 'in the middle');
		});
	});

	await t.test('a uniform may have a name that every JavaScript object has', () => visit(withSource(INHERITED_NAMES), { hash: '#anna/Good' }, async tab => {
		assert.equal(await tab.run(), true);
		assert.equal(await tab.frame(16), 1, 'it is drawn, and asks for the next frame');
	}));

	await t.test('what needs a phone says so', () => visit(site, { hash: '#anna/Tilt' }, async tab => {
		assert.match(await tab.text('.about'), /On the phone it follows how you tilt and turn it\. Here it is drawn as if held still\./);
	}));

	await t.test('hostile words stay text, and only https leads out', async () => {
		const evil = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>';
		const bad = withFirstPick(site, {
			name: evil,
			line: evil,
			author: evil,
			repository: 'javascript:window.hit=1',
			talk: 'http://git.test/1',
			comments: 2,
			licenceText: 'https://elsewhere.test/x',
			zip: { url: 'https://elsewhere.test/x.zip', bytes: 1, sha256: '' },
		}, evil);
		await visit(bad, {}, async tab => {
			assert.equal(await tab.text('h2'), evil);
			assert.equal(await tab.text('.entry span'), evil);
			await tab.tap('.entry a');
			await tab.running();
			assert.equal(await tab.text('h1'), evil);
			assert.equal(await tab.evaluate(`document.querySelectorAll('main script, main img[src$=x]').length`), 0);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
			const here = 'location.protocol + location.host';
			assert.deepEqual(await tab.evaluate(`[...document.querySelectorAll('main a')].map(a => a.protocol + a.host).filter(there => there !== ${here})`), []);
		});
		const search = changed<SearchFile>(site, 'search.json', file => { file.shaders = [['anna/Good', evil, evil, evil, 'https://elsewhere.test/x.webp']]; });
		await visit(search, { hash: '#search:onerror' }, async tab => {
			assert.equal(await tab.text('.entry span'), evil);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
		});
	});

	await t.test('where to like and comment is linked before anybody did', async () => {
		const asks = (comments: number, text: string) => visit(withFirstPick(site, { talk: 'https://talk.test/1', dislikes: 7, comments }), {}, async tab => {
			await tab.tap('.entry a');
			await tab.running();
			assert.equal(await tab.text('a[href="https://talk.test/1"]'), text);
			assert.doesNotMatch(await tab.text('main'), /dislike|7/);
		});
		await asks(0, 'Like or comment');
		await asks(2, '2 comments');
	});

	await t.test('an index of another version is not guessed at', () => visit(changed<{ version: number }>(site, 'index.json', index => { index.version = 2; }), {}, async tab => {
		assert.match(await tab.text('main'), /newer form \(2\)/);
		assert.deepEqual(await tab.texts('.entry'), []);
	}));

	await t.test('an old id leads to the new one, and one that never was is said to be gone', async () => {
		world.commit('anna/s', { 'README.md': README.replace('Tilt.frag', 'Lean.frag') });
		world.rename('anna/s', 'Tilt.frag', 'Lean.frag');
		const { out } = await bench.run({ repository: REPOSITORY });
		assert.deepEqual(read<MovedIds>(path.join(out, 'moved-ids.json')).moved, { 'anna/Tilt': 'anna/Lean' });
		await visit(out, { hash: '#anna/Tilt' }, async tab => {
			await tab.until(`document.querySelector('.stage')`);
			assert.equal(await tab.evaluate('location.hash'), '#anna/Lean');
			assert.equal(await tab.text('h1'), 'Café');
			await tab.go('#anna/Never');
			assert.equal(await tab.text('h1'), 'This shader is gone');
		});
	});
});

test('5,000 shaders: every list opens by pages', { skip }, async () => {
	const dir = path.join(tmp('community-many-'), 'site');
	const authors = Array.from({ length: 500 }, (_, i) => `author${i}`);
	const entries = Array.from({ length: 5000 }, (_, i): Entry => ({
		id: `author${i % 500}/S ${i}`,
		name: `Shader ${i}`,
		line: 'A sentence',
		author: `author${i % 500}`,
		repository: 'https://git.test/x',
		commit: 'c',
		code: null,
		licence: 'MIT',
		licenceText: 'licences/x.txt',
		groups: GROUPS.filter((_, bit) => (i >> bit) % 2),
		passes: 1,
		picture: 'pictures/x.webp',
		square: 'pictures/x-sq.webp',
		run: 'runs/x.json',
		zip: { url: 'zips/x.zip', bytes: 1, sha256: 'x' },
		likes: i % 2,
		dislikes: 1,
		comments: 0,
		opens: 0,
		talk: null,
		since: '2026-12-20',
		changed: '2026-12-20',
	}));
	const site = new Site(dir, new Previous(null));
	const picks = [{ heading: 'Some', ids: entries.slice(0, 3).map(entry => entry.id) }];
	writeLists(site, { entries, picks, groups: GROUPS, moved: {}, authors, add: null, report: null });
	writePage(site);
	await visit(dir, {}, async (tab, server) => {
		assert.equal(await tab.evaluate(`document.querySelector('.add')`), null, 'no repository is known, so nothing links to one');
		assert.equal(await tab.evaluate(`document.documentElement.textContent.includes('{repository}')`), false);
		const links = await tab.evaluate<string[]>(`[...document.querySelectorAll('header nav a')].map(a => a.getAttribute('href'))`);
		const lists = links.filter(hash => hash !== '#');
		assert.equal(lists.length, 1 + GROUPS.length);
		for (const hash of lists) {
			const { pages } = read<ListPage>(path.join(dir, `lists/${hash.slice('#list:'.length)}-1.json`));
			await tab.go(hash);
			assert.equal((await tab.texts('.entry')).length, 50, hash);
			assert.deepEqual(await tab.texts('.pages > *'), [`Page 1 of ${pages}`, 'Next']);
			await tab.go(`${hash}:${pages}`);
			assert.ok((await tab.texts('.entry')).length <= 50);
			assert.deepEqual(await tab.texts('.pages > *'), ['Previous', `Page ${pages} of ${pages}`]);
		}
		assert.equal(server.asked.filter(rel => rel.startsWith('lists/')).length, 2 * lists.length, 'only the pages that were shown are read');
		await tab.go('#list:new:101');
		assert.equal(await tab.text('h1'), 'Nothing here');
		await tab.go('#search:shader');
		assert.equal((await tab.texts('.entry')).length, 50);
		assert.equal(await tab.text('[role=status]'), '5000 shaders');
	});
});
