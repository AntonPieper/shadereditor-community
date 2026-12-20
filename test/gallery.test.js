'use strict';
// The page itself, in a browser: what it shows of the index, how it treats strangers' words and code,
// and that a shader runs there as the build drew it. Needs a Chrome (set CHROME).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { writePage } = require('../build/gallery');
const { Site, Previous, writeSite } = require('../build/store');
const { GROUPS } = require('../build/groups');
const { world, tmp, MIT, good, readme, skip, read, bench } = require('./helpers');
const { serve, open } = require('./browser');

const REPOSITORY = 'https://git.test/list/community';
const ANNA = {
	LICENSE: MIT,
	'README.md': readme([['Mine', [['Good', 'Good.frag', 'A good one'], ['Multi', 'Multi/', 'Two passes & a "trail"'], ['Touchy', 'Touchy.frag', 'Follows the finger'], ['Café', 'Tilt.frag', 'Leans']]]]),
	'Good.frag': good(1),
	// three passes drawn by three rules: half the size, its own last frame, and what is current
	'Multi/main.frag': 'precision mediump float;\n#pragma se input "trail.frag"\nuniform sampler2D trail;\n#pragma se input "wave.frag" filter=linear\nuniform sampler2D wave;\nuniform vec2 resolution;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(texture2D(trail, uv).r, texture2D(wave, uv).gb, 1.0); }\n',
	'Multi/wave.frag': 'precision mediump float;\n#pragma se target scale=0.5\nuniform vec2 resolution; uniform float time;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(0.0, 0.5 + 0.5 * sin(uv.y * 6.0 + time), uv.x, 1.0); }\n',
	'Multi/trail.frag': 'precision mediump float;\nuniform sampler2D backbuffer; uniform vec2 resolution; uniform float time;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; float now = step(abs(uv.y - fract(time * 0.2)), 0.1); gl_FragColor = vec4(max(now, texture2D(backbuffer, uv).r - 0.008), 0.0, 0.0, 1.0); }\n',
	'Touchy.frag': 'precision mediump float;\nuniform vec2 resolution; uniform vec2 touch;\nvoid main() { gl_FragColor = vec4(touch / resolution, gl_FragCoord.y / resolution.y, 1.0); }\n',
	'Tilt.frag': 'precision mediump float;\nuniform vec2 resolution; uniform vec3 gravity;\nvoid main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, gravity.y / 10.0, 1.0); }\n',
};
const canvas = `document.querySelector('canvas')`;
const still = `document.querySelector('.stage').dataset.state === 'still'`;

/** Run f with a tab on the page of `dir`; everything is closed whatever happens, and nothing may have broken the page's own policy. */
async function visit(dir, opts, f) {
	const s = await serve(dir, opts.hold);
	try {
		const tab = await open(s.url + (opts.hash || ''), opts);
		try { await tab.shown(); await f(tab, s); assert.deepEqual(await tab.evaluate('broken'), []); } finally { tab.close(); }
	} finally { await s.close(); }
}
/** A copy of a site in which `rel` is changed by f. */
function changed(dir, rel, f) {
	const to = path.join(tmp('community-copy-'), 'site');
	fs.cpSync(dir, to, { recursive: true });
	const j = read(path.join(to, rel)); f(j); fs.writeFileSync(path.join(to, rel), JSON.stringify(j));
	return to;
}

test('the page of a site built from repositories', { skip }, async t => {
	const w = world();
	w.commit('anna/s', ANNA);
	const b = bench([['anna', 'https://git.test/anna/s']]);
	const first = await b.run({ repository: REPOSITORY });
	const site = first.out, entry = id => first.entries.find(e => e.id === id);
	assert.deepEqual(first.refused, []);

	await t.test('it opens at the picks, lists only what holds something, and loads no more than that', () => visit(site, {}, async (tab, s) => {
		assert.deepEqual(await tab.texts('main h2'), ['Mine']);
		assert.deepEqual(await tab.texts('.entry span'), ['Good']);
		assert.deepEqual(await tab.texts('.entry p'), ['A good one', 'anna'], 'no count that is 0');
		assert.deepEqual(await tab.texts('header nav a'), ['Picks', 'New', 'Touch', 'Tilt', 'Multipass']);
		assert.equal(await tab.evaluate(`document.querySelector('.add').href`), REPOSITORY + '#add-your-shaders');
		for (const rel of ['search.json', 'runtime.js', 'player.js', entry('anna/Good').run]) assert.ok(!s.asked.includes(rel), `${rel} is not loaded yet`);
		await tab.go('#list:new');
		assert.deepEqual(await tab.texts('.entry span'), read(path.join(site, 'lists/new-1.json')).shaders.map(e => e.name), 'the list says what the index says');
	}));

	await t.test('a search finds words of the name, the sentence and the author, and says when there is nothing', () => visit(site, {}, async (tab, s) => {
		await tab.go('#search:cafe');
		assert.deepEqual(await tab.texts('.entry span'), ['Café'], 'with or without accents');
		await tab.go('#search:ANNA two');
		assert.deepEqual(await tab.texts('.entry span'), ['Multi']);
		await tab.go('#search:waterfall');
		assert.match(await tab.text('h1'), /Nothing found for “waterfall”/);
		assert.equal(s.asked.filter(r => r === 'search.json').length, 1, 'read once');
	}));

	await t.test('a shader runs as the build drew it, at the same moment', () => visit(site, { width: 1280, hash: '#anna/Multi' }, async tab => {
		assert.equal(await tab.run(), true);
		// How far the canvas is from the build's picture: mean difference of a channel, 0..255.
		const away = ms => tab.evaluate(`(async () => {
			const p = document.querySelector('.stage img'); await p.decode();
			await test.frame(${ms});
			const read = x => { const c = document.createElement('canvas'); c.width = 270; c.height = 600; const g = c.getContext('2d'); g.drawImage(x, 0, 0, 270, 600); return g.getImageData(0, 0, 270, 600).data; };
			const a = read(${canvas}), b = read(p); let sum = 0;
			for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
			return sum / (a.length * 3 / 4);
		})()`);
		const early = await away(1000 / 30);
		for (let k = 2; k < 90; k++) await tab.frame(1000 / 30);
		const there = await away(1000 / 30);
		assert.ok(there < 4, `at 3 s it is ${there} away`);
		assert.ok(early > 4 * there, `and the measure tells another moment: ${early}`);
	}));

	await t.test('a tap in a list opens the shader and runs it; an address alone does not, nor a tap where motion is unwanted', async () => {
		await visit(site, {}, async (tab, s) => {
			await tab.tap('.entry a');
			assert.equal(await tab.running(), true);
			assert.equal(await tab.evaluate('location.hash'), '#anna/Good');
			assert.ok(s.asked.includes(entry('anna/Good').run));
		});
		await visit(site, { hash: '#anna/Good' }, async (tab, s) => {
			assert.equal(await tab.evaluate(still), true);
			assert.ok(!s.asked.includes('runtime.js'));
			assert.equal(await tab.evaluate(`document.querySelector('.actions a').pathname`), '/community/' + entry('anna/Good').zip.url);
		});
		await visit(site, { reduced: true }, async (tab, s) => {
			await tab.tap('.entry a');
			await tab.until(`document.querySelector('.stage')`); await tab.shown();
			assert.equal(await tab.evaluate(still), true);
			assert.ok(!s.asked.includes('runtime.js'));
			assert.equal(await tab.run(), true, 'Run is the person\'s own tap');
		});
	});

	await t.test('shaders started and left one after the other: one canvas at most, every context let go', () => visit(site, {
		before: `window.contexts = []; { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { const c = get.call(this, k, ...a); if (k === 'webgl2') contexts.push(c); return c; }; }`,
	}, async tab => {
		for (const id of ['Multi', 'Good', 'Touchy', 'Multi', 'Tilt', 'Good']) {
			await tab.go(`#anna/${id}`);
			assert.equal(await tab.evaluate('contexts.every(c => c.isContextLost())'), true, `before ${id} nothing is left`);
			assert.equal(await tab.run(), true, id);
			assert.equal(await tab.evaluate(`document.querySelectorAll('canvas').length`), 1);
		}
		await tab.go('#list:new');
		assert.equal(await tab.evaluate('contexts.length + " " + contexts.every(c => c.isContextLost())'), '6 true');
		assert.equal(await tab.frame(16), 0, 'and no frame is asked for');
	}));

	await t.test('Run pressed in the old view while the new one is loading leaves nothing running', async () => {
		let release, held; const asked = new Promise(r => { held = r; });
		const hold = rel => rel === 'lists/new-1.json' ? (held(), new Promise(r => { release = r; })) : null;
		await visit(site, { hold, hash: '#anna/Good' }, async tab => {
			await tab.evaluate(`void (location.hash = '#list:new')`);
			await asked;
			assert.equal(await tab.run(), true, 'the old view still answers');
			release(); await tab.shown();
			assert.equal(await tab.text('h1'), 'New');
			assert.equal(await tab.frame(16), 0, 'it was stopped with its view');
			assert.equal(await tab.evaluate('Runtime.context().isContextLost()'), true);
		});
	});

	await t.test('a slow GPU gets fewer pixels; one that never finishes gets the picture and a sentence', () => visit(site, { hash: '#anna/Good' }, async tab => {
		const pixels = `${canvas}.width * ${canvas}.height`;
		assert.equal(await tab.run(), true);
		const full = await tab.evaluate(pixels);
		await tab.evaluate(`document.querySelector('.actions button').click()`);
		await tab.evaluate(`void (test.slow = p => p > ${full / 3} ? 4 : 0)`);
		assert.equal(await tab.run(), true);
		const less = await tab.evaluate(pixels);
		assert.ok(less <= full / 3 && less > full / 8, `${less} of ${full}`);
		await tab.evaluate(`void (test.slow = p => p > ${full / 7} ? 8 : 0)`);   // it becomes slower while it runs
		for (let k = 0; k < 90; k++) await tab.frame(1000 / 60);
		assert.ok(await tab.evaluate(pixels) <= full / 7, 'it follows');
		await tab.evaluate('void (test.slow = () => Infinity)');
		for (let k = 0; k < 5; k++) await tab.frame(600);
		assert.match(await tab.text('[role=status]'), /too heavy for this device/);
		assert.equal(await tab.evaluate(`${still} && !${canvas}`), true);
	}));

	await t.test('a lost context or code that does not compile leaves the picture and one sentence', async () => {
		await visit(site, { hash: '#anna/Good' }, async tab => {
			assert.equal(await tab.run(), true);
			await tab.evaluate(`Runtime.context().getExtension('WEBGL_lose_context').loseContext()`);
			await tab.until(still);
			assert.match(await tab.text('[role=status]'), /graphics driver gave up/);
			assert.equal(await tab.run(), true, 'it can be run again');
		});
		const broken = changed(site, entry('anna/Good').run, j => { j.passes[0].source = 'void main() { nonsense }'; });
		await visit(broken, { hash: '#anna/Good' }, async tab => {
			assert.match(await tab.run(), /does not run on this device/);
			assert.equal(await tab.evaluate(`${still} && !${canvas}`), true);
		});
	});

	await t.test('a hidden page draws nothing, and its time does not pass', () => visit(site, { hash: '#anna/Good' }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.evaluate('window.times = []; { const f = Runtime.frame; Runtime.frame = (t, S) => { times.push(t); f(t, S); }; }');
		await tab.frame(100);
		const hide = v => tab.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${v} }); document.dispatchEvent(new Event('visibilitychange')); 0`);
		await hide(true);
		assert.equal(await tab.frame(60000), 0);
		await hide(false);
		await tab.frame(100); await tab.frame(100);
		const times = await tab.evaluate('times');
		assert.ok(times[times.length - 1] < 0.35, `${times}`);
	}));

	await t.test('the finger is the shader\'s touch', () => visit(site, { hash: '#anna/Touchy' }, async tab => {
		assert.equal(await tab.run(), true);
		await tab.evaluate('scrollTo(0, 0)');
		const box = await tab.evaluate(`(b => [b.x, b.y, b.width, b.height])(${canvas}.getBoundingClientRect())`);
		const at = (type, x, y) => tab.call('Input.dispatchMouseEvent', { type, x: box[0] + box[2] * x, y: box[1] + box[3] * y, button: 'left', buttons: 1, clickCount: 1 });
		await at('mousePressed', 0.25, 0.5); await at('mouseMoved', 0.75, 0.2);
		const px = await tab.evaluate(`test.frame(16).then(() => { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(${canvas}, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; })`);
		assert.ok(Math.abs(px[0] / 255 - 0.75) < 0.02 && Math.abs(px[1] / 255 - 0.8) < 0.02, `${px}`);
	}));

	await t.test('the camera fills the screen and is cropped, not stretched', async () => {
		for (const width of [412, 1280]) await visit(site, { width, height: 500, hash: '#anna/Good' }, async tab => {
			assert.equal(await tab.run(), true);
			const [[x, , , y], [ax, ay], w, h] = await tab.evaluate(`(S => [S.cameraOrientation, S.cameraAddent, ${canvas}.width, ${canvas}.height])(Runtime.sensors(0))`);
			const wide = x * 480 / w, high = y * 640 / h;   // camera pixels to one of the screen
			assert.ok(Math.abs(wide / high - 1) < 1e-6, `${wide} and ${high}`);
			assert.equal(Math.max(x, y), 1);
			assert.ok(Math.abs(ax * 2 + x - 1) < 1e-6 && Math.abs(ay * 2 + y - 1) < 1e-6, 'in the middle');
		});
	});

	await t.test('what needs a phone says so', () => visit(site, { hash: '#anna/Tilt' }, async tab => {
		assert.match(await tab.text('.about'), /On the phone it follows how you tilt and turn it\. Here it is drawn as if held still\./);
	}));

	await t.test('hostile words stay text, and only https leads out', async () => {
		const evil = '<img src=x onerror="window.hit=1"><script>window.hit=1</script>';
		const bad = changed(site, 'index.json', j => { Object.assign(j.picks[0].shaders[0], { name: evil, line: evil, author: evil, repository: 'javascript:window.hit=1', talk: 'http://git.test/1', comments: 2, licenceText: 'https://elsewhere.test/x', zip: { url: 'https://elsewhere.test/x.zip', bytes: 1 } }); j.picks[0].heading = evil; });
		await visit(bad, {}, async tab => {
			assert.equal(await tab.text('h2'), evil);
			assert.equal(await tab.text('.entry span'), evil);
			await tab.tap('.entry a'); await tab.running();
			assert.equal(await tab.text('h1'), evil);
			assert.equal(await tab.evaluate(`document.querySelectorAll('main script, main img[src$=x]').length`), 0);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
			assert.deepEqual(await tab.evaluate(`[...document.querySelectorAll('main a')].map(a => a.protocol + a.host).filter(x => x !== location.protocol + location.host)`), []);
		});
		const search = changed(site, 'search.json', j => { j.shaders = [['anna/Good', evil, evil, evil, 'https://elsewhere.test/x.webp']]; });
		await visit(search, { hash: '#search:onerror' }, async tab => {
			assert.equal(await tab.text('.entry span'), evil);
			assert.equal(await tab.evaluate('typeof hit'), 'undefined');
		});
	});

	await t.test('where to like and comment is linked before anybody did', async () => {
		const asks = async (e, text) => visit(changed(site, 'index.json', j => { Object.assign(j.picks[0].shaders[0], { talk: 'https://talk.test/1', dislikes: 7, ...e }); }), {}, async tab => {
			await tab.tap('.entry a'); await tab.running();
			assert.equal(await tab.text('a[href="https://talk.test/1"]'), text);
			assert.doesNotMatch(await tab.text('main'), /dislike|7/);
		});
		await asks({ comments: 0 }, 'Like or comment');
		await asks({ comments: 2 }, '2 comments');
	});

	await t.test('an index of another version is not guessed at', () => visit(changed(site, 'index.json', j => { j.version = 2; }), {}, async tab => {
		assert.match(await tab.text('main'), /newer form \(2\)/);
		assert.deepEqual(await tab.texts('.entry'), []);
	}));

	await t.test('an old id leads to the new one, and one that never was is said to be gone', async () => {
		w.commit('anna/s', { 'README.md': ANNA['README.md'].replace('Tilt.frag', 'Lean.frag') });
		w.rename('anna/s', 'Tilt.frag', 'Lean.frag');
		const r = await b.run({ repository: REPOSITORY });
		assert.deepEqual(read(path.join(r.out, 'moved-ids.json')).moved, { 'anna/Tilt': 'anna/Lean' });
		await visit(r.out, { hash: '#anna/Tilt' }, async tab => {
			await tab.until(`document.querySelector('.stage')`);
			assert.equal(await tab.evaluate('location.hash'), '#anna/Lean');
			assert.equal(await tab.text('h1'), 'Café');
			await tab.go('#anna/Never');
			assert.equal(await tab.text('h1'), 'This shader is gone');
		});
	});
});

test('5,000 shaders: every list opens by pages', { skip }, async () => {
	const dir = path.join(tmp('community-many-'), 'site'), authors = Array.from({ length: 500 }, (_, i) => `author${i}`);
	const entries = Array.from({ length: 5000 }, (_, i) => ({
		id: `${authors[i % 500]}/S ${i}`, name: `Shader ${i}`, line: 'A sentence', author: authors[i % 500], repository: 'https://git.test/x', commit: 'c', licence: 'MIT', licenceText: 'licences/x.txt',
		groups: GROUPS.filter((_, k) => (i >> k) % 2), passes: 1, picture: 'pictures/x.webp', square: 'pictures/x-sq.webp', run: 'runs/x.json', zip: { url: 'zips/x.zip', bytes: 1, sha256: 'x' },
		likes: i % 2, dislikes: 1, comments: 0, opens: 0, talk: null, since: '2026-12-20', changed: '2026-12-20',
	}));
	const site = new Site(dir, new Previous(null));
	writeSite(site, { entries, picks: [{ heading: 'Some', ids: entries.slice(0, 3).map(e => e.id) }], groups: GROUPS, moved: {}, authors });
	writePage(site);
	await visit(dir, {}, async (tab, s) => {
		assert.equal(await tab.evaluate(`document.querySelector('.add')`), null, 'no repository is known, so nothing links to one');
		assert.equal(await tab.evaluate(`document.documentElement.textContent.includes('{repository}')`), false);
		const lists = (await tab.evaluate(`[...document.querySelectorAll('header nav a')].map(a => a.getAttribute('href'))`)).filter(h => h !== '#');
		assert.equal(lists.length, 1 + GROUPS.length);
		for (const h of lists) {
			const pages = read(path.join(dir, `lists/${h.slice(6)}-1.json`)).pages;
			await tab.go(h);
			assert.equal((await tab.texts('.entry')).length, 50, h);
			assert.deepEqual(await tab.texts('.pages > *'), [`Page 1 of ${pages}`, 'Next']);
			await tab.go(`${h}:${pages}`);
			assert.ok((await tab.texts('.entry')).length <= 50);
			assert.deepEqual(await tab.texts('.pages > *'), ['Previous', `Page ${pages} of ${pages}`]);
		}
		assert.equal(s.asked.filter(r => r.startsWith('lists/')).length, 2 * lists.length, 'only the pages that were shown are read');
		await tab.go('#list:new:101');
		assert.equal(await tab.text('h1'), 'Nothing here');
		await tab.go('#search:shader');
		assert.equal((await tab.texts('.entry')).length, 50);
		assert.equal(await tab.text('[role=status]'), '5000 shaders');
	});
});
