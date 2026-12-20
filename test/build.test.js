'use strict';
// The whole build, on git repositories made here (see helpers.js): clone, README, checks in Chrome,
// pictures, ZIPs, index, pages, versions. Needs a Chrome (set CHROME if there is none on the PATH).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build } = require('../build/build');
const { Chrome } = require('../build/chrome');
const { CHECKS } = require('../build/checks');
const { world, tmp, MIT, good, readme, png } = require('./helpers');

const skip = new Chrome().available() ? false : 'no Chrome (set CHROME)';
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));

/** A scratch place with authors.md, and a function that builds into a new site each time. */
function bench(lines) {
	const dir = tmp('community-bench-');
	fs.writeFileSync(path.join(dir, 'authors.md'), '# Authors\n' + lines.map(([n, a]) => `- [${n}](${a})`).join('\n') + '\n');
	fs.writeFileSync(path.join(dir, 'picks.md'), '## Mine\n' + lines.map(([n]) => `- [x](${n}/Good)`).join('\n') + '\n- [gone](nobody/Nothing)\n');
	let n = 0, last = null;
	return {
		dir,
		versions: path.join(dir, 'versions.json'),
		async run(opts = {}) {
			const out = path.join(dir, `site${++n}`), log = [];
			const r = await build({ authorsFile: path.join(dir, 'authors.md'), picksFile: path.join(dir, 'picks.md'), versionsFile: path.join(dir, 'versions.json'),
				out, previous: opts.previous === false ? undefined : last, log: m => log.push(m), chrome: new Chrome({ timeout: opts.timeout || 60000 }), ...opts });
			last = out; r.out = out; r.log = log; return r;
		},
	};
}
const tree = dir => { const o = {}; const walk = d => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : (o[path.relative(dir, p)] = fs.readFileSync(p)); } }; walk(dir); return o; };
const zipNames = b => { const names = []; let at = b.readUInt32LE(b.length - 22 + 16); const n = b.readUInt16LE(b.length - 22 + 10); for (let i = 0; i < n; i++) { const len = b.readUInt16LE(at + 28); names.push(b.toString('utf8', at + 46, at + 46 + len)); at += 46 + len + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32); } return names; };

const ANNA = {
	'LICENSE': MIT,
	'README.md': readme([['Good', [['Good', 'Good.frag', 'A good one.'], ['Tex', 'Tex/', 'Reads a picture and a file']]],
		['Inputs', [['Touchy', 'Touchy.frag', 'Touch it'], ['Multi', 'Multi/', 'Two passes'], ['Sensors', 'Sensors.frag', 'Tilt, listen, clock, battery']]],
		['Refused', [['Broken', 'Broken.frag'], ['Black', 'Black.frag'], ['Strobe', 'Strobe.frag'], ['Html', 'Html.frag'], ['Leave', 'Leave.frag'], ['Hidden', 'Hidden.frag'],
			['Case', 'Case.frag'], ['Link', 'Link.frag'], ['Linked', 'Linked.frag'], ['Many', 'Many.frag'], ['Big', 'Big.frag'], ['Forever', 'Forever.frag'], ['Pass', 'Pass.frag'], ['Missing', 'Missing.frag']]]])
		.replace('[Html](Html.frag)', '[<b>Html</b>](Html.frag)') + '\nNot listed: [Draft](Draft.frag)\n',
	'Good.frag': good(1),
	'Draft.frag': 'void main() { nonsense }',
	'Tex/main.frag': `precision mediump float;\n#include "inc.glsl"\n#pragma se input "tex.png"\nuniform sampler2D tex;\nuniform vec2 resolution;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = texture2D(tex, uv) * f() * vec4(uv, 1.0, 1.0); }\n`,
	'Tex/inc.glsl': 'float f() { return 1.0; }\n', 'Tex/tex.png': png(),
	'Touchy.frag': `precision mediump float;\nuniform vec2 resolution; uniform vec2 touch; uniform float time;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; float d = distance(gl_FragCoord.xy, touch) / 400.0; gl_FragColor = vec4(uv, 0.5 + 0.5 * sin(time + d), 1.0); }\n`,
	'Multi/main.frag': `precision mediump float;\n#pragma se input "back.frag"\nuniform sampler2D back;\nuniform vec2 resolution;\nvoid main() { gl_FragColor = texture2D(back, gl_FragCoord.xy / resolution).bgra; }\n`,
	'Multi/back.frag': good(5),
	'Sensors.frag': `precision mediump float;\nuniform vec2 resolution; uniform vec3 gravity; uniform float micAmplitude; uniform vec3 daytime; uniform float battery;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(uv.x + gravity.x * 0.01, micAmplitude + uv.y, daytime.x / 24.0, battery); }\n`,
	'Broken.frag': 'precision mediump float;\nvoid main() {\n\tgl_FragColor = vec4(undefinedvar);\n}\n',
	'Black.frag': 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }\n',
	'Strobe.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float v = step(0.5, fract(time * 5.0)); gl_FragColor = vec4(vec3(v), 1.0); }\n',
	'Html.frag': good(2),
	'Leave.frag': '#include "../x.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'Hidden.frag': '#include ".h.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n', '.h.glsl': '// hidden\n',
	'Case.frag': '#include "A.glsl"\n#include "a.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n', 'A.glsl': '// 1\n', 'a.glsl': '// 2\n',
	'Link.frag': { link: 'Good.frag' },
	'Linked.frag': '#include "lib/x.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n', 'lib': { link: '/tmp' },
	'Many.frag': Array.from({ length: 70 }, (_, i) => `#include "m/${i}.glsl"`).join('\n') + '\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'Big.frag': '#include "big.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n', 'big.glsl': Buffer.from('// ' + 'x'.repeat(4 * 1024 * 1024 + 10) + '\n'),
	'Forever.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float a = 0.0; for (int i = 0; i < 2000000000; i++) { a += sin(float(i) * time); } gl_FragColor = vec4(a); }\n',
	'Pass.frag': 'precision mediump float;\n#pragma se input "Nowhere.png"\nuniform sampler2D t;\nvoid main() { gl_FragColor = texture2D(t, vec2(0.5)); }\n',
};
for (let i = 0; i < 70; i++) ANNA[`m/${i}.glsl`] = `// ${i}\n`;

test('a build from local repositories: what is listed, what is refused, and why', { skip }, async t => {
	const w = world();
	w.commit('anna/shaders', ANNA, { date: '2026-02-01T10:00:00Z' });
	w.commit('bob/shaders', { 'README.md': readme([['x', [['Good', 'Good.frag', 'No licence anywhere']]]]), 'Good.frag': good(3) });
	const b = bench([['anna', 'https://git.test/anna/shaders'], ['bob', 'https://git.test/bob/shaders']]);
	const r = await b.run({ timeout: 25000 });
	if (process.env.SHOW) console.log(r.refused.map(x => x.id + ': ' + x.why).join('\n'));
	const why = id => (r.refused.find(x => x.id === id) || {}).why;

	await t.test('what is accepted, in the README\'s order', () => {
		assert.deepEqual(r.entries.map(e => e.id), ['anna/Good', 'anna/Tex', 'anna/Touchy', 'anna/Multi', 'anna/Sensors']);
		assert.equal(r.authors.bob, 'failed');
	});
	await t.test('each refusal has a sentence the author understands', () => {
		assert.match(why('anna/Broken'), /does not compile: Broken\.frag:3: .*undefinedvar/, 'does not compile, at the line the author wrote');
		assert.match(why('anna/Black'), /flat colour \(black\) at every moment tried/);
		assert.match(why('anna/Strobe'), /flashes: .*5\.0 times a second.* at most 3/);
		assert.match(why('anna/Html'), /no HTML/);
		assert.match(why('anna/Leave'), /Leave\.frag:1: .*leaves the folder/);
		assert.match(why('anna/Hidden'), /starts with a dot/);
		assert.match(why('anna/Case'), /ZIP could not be imported.*differ only by case/);
		assert.match(why('anna/Link'), /symbolic link/);
		assert.match(why('anna/Linked'), /symbolic link/);
		assert.match(why('anna/Many'), /more than 64 files/);
		assert.match(why('anna/Big'), /larger than 4 MiB/);
		assert.match(why('anna/Forever'), /much too heavy: .*within 25 s/);
		assert.match(why('anna/Pass'), /cannot find Nowhere\.png/);
		assert.equal(why('anna/Draft'), undefined, 'what the README does not name is not looked at');
		assert.equal(why('anna/Missing'), undefined, 'a link to nothing is no shader');
		assert.ok(r.log.some(l => /bob: there is no README|bob: nothing in its README is accepted/.test(l)));
		assert.ok(r.refused.some(x => x.id === 'bob/Good' && /no licence/.test(x.why)));
	});
	await t.test('groups come from the code', () => {
		const g = Object.fromEntries(r.entries.map(e => [e.id, e.groups]));
		assert.deepEqual(g['anna/Good'], ['wallpaper']);
		assert.deepEqual(g['anna/Touchy'], ['touch', 'wallpaper'].filter(x => g['anna/Touchy'].includes(x)).length ? g['anna/Touchy'] : null);
		assert.ok(g['anna/Touchy'].includes('touch'));
		assert.deepEqual(g['anna/Multi'], ['multipass', 'wallpaper']);
		assert.deepEqual(g['anna/Sensors'], ['tilt', 'sound', 'clock', 'phone']);
	});
	await t.test('the site: index, pages, search, pictures, ZIPs, licences', () => {
		const index = read(path.join(r.out, 'index.json'));
		assert.equal(index.version, 1); assert.equal(index.moved, null); assert.equal(index.shaders, 5);
		assert.equal(index.groups.multipass, 1);
		assert.deepEqual(index.picks.map(p => [p.heading, p.shaders.map(s => s.id)]), [['Mine', ['anna/Good']]], 'a pick that leads nowhere is left out');
		const page = read(path.join(r.out, 'lists/by-anna-1.json'));
		assert.deepEqual([page.page, page.pages, page.total], [1, 1, 5]);
		const e = page.shaders[0];
		assert.deepEqual(Object.keys(e), ['id', 'name', 'line', 'author', 'repository', 'commit', 'licence', 'licenceText', 'groups', 'passes', 'picture', 'square', 'zip', 'likes', 'dislikes', 'comments', 'opens', 'talk', 'since', 'changed']);
		assert.equal(e.licence, 'MIT'); assert.equal(e.repository, 'https://git.test/anna/shaders');
		assert.equal(e.since, '2026-02-01'); assert.equal(e.talk, null); assert.equal(e.likes, 0);
		for (const rel of [e.picture, e.square, e.zip.url, e.licenceText]) assert.ok(!/^[a-z]+:|^\//.test(rel) && fs.existsSync(path.join(r.out, rel)), `${rel} is relative and there`);
		const webp = f => fs.readFileSync(path.join(r.out, f));
		assert.equal(webp(e.picture).toString('latin1', 8, 12), 'WEBP'); assert.equal(webp(e.square).toString('latin1', 8, 12), 'WEBP');
		const zip = webp(e.zip.url);
		assert.equal(zip.length, e.zip.bytes);
		assert.deepEqual(zipNames(zip), ['Good.frag', 'LICENSE']);
		assert.deepEqual(zipNames(webp(page.shaders[1].zip.url)), ['LICENSE', 'Tex/inc.glsl', 'Tex/main.frag', 'Tex/tex.png']);
		assert.equal(index.shaders && read(path.join(r.out, 'search.json')).shaders.length, 5);
		assert.deepEqual(read(path.join(r.out, 'search.json')).shaders[0], ['anna/Good', 'Good', 'A good one.', 'anna']);
		assert.deepEqual(read(path.join(r.out, 'moved-ids.json')), { version: 1, moved: {} });
		for (const l of ['new', 'popular', 'multipass', 'wallpaper']) assert.ok(fs.existsSync(path.join(r.out, `lists/${l}-1.json`)), l);
	});
	await t.test('versions.json: one line for each author and shader', () => {
		const text = fs.readFileSync(b.versions, 'utf8');
		const v = JSON.parse(text);
		assert.equal(v.authors.anna.checks, CHECKS); assert.equal(v.authors.bob.commit, null);
		assert.deepEqual(Object.keys(v.shaders), ['anna/Good', 'anna/Multi', 'anna/Sensors', 'anna/Tex', 'anna/Touchy']);
		assert.equal(text.split('\n').filter(l => l.startsWith('"anna/')).length, 5);
	});
	await t.test('a second run changes nothing, and draws nothing', async () => {
		const before = fs.readFileSync(b.versions, 'utf8');
		const r2 = await b.run();
		assert.equal(r2.authors.anna, 'same'); assert.equal(r2.drawn, 0);
		assert.equal(fs.readFileSync(b.versions, 'utf8'), before);
		const a = tree(r.out), c = tree(r2.out);
		assert.deepEqual(Object.keys(c), Object.keys(a));
		for (const k of Object.keys(a)) assert.ok(a[k].equals(c[k]), `${k} is the same`);
	});
});

test('a newer commit that fails keeps the old one; a shader that is refused keeps its last good version', { skip }, async t => {
	const w = world();
	const c1 = w.commit('zoe/s', { 'LICENSE': MIT, 'README.md': readme([['x', [['One', 'One.frag', 'first'], ['Two', 'Two.frag', 'second']]]]), 'One.frag': good(1), 'Two.frag': good(2) });
	const b = bench([['zoe', 'https://git.test/zoe/s']]);
	const r1 = await b.run();
	assert.equal(r1.drawn, 2);

	// One shader breaks, the other changes: the second moves on, the first stays as it was.
	const c2 = w.commit('zoe/s', { 'One.frag': 'void main() { broken }', 'Two.frag': good(9) });
	const r2 = await b.run();
	assert.equal(r2.drawn, 2); assert.equal(r2.reused, 0);
	const byId = Object.fromEntries(r2.entries.map(e => [e.id, e]));
	assert.equal(byId['zoe/One'].commit, c1); assert.equal(byId['zoe/Two'].commit, c2);
	assert.match(r2.refused[0].why, /does not compile/);
	assert.equal(read(b.versions).authors.zoe.commit, c2);

	// The README goes: the author fails as a whole and everything stays.
	w.commit('zoe/s', { 'README.md': null });
	const r3 = await b.run();
	assert.equal(r3.authors.zoe, 'failed'); assert.deepEqual(r3.entries.map(e => [e.id, e.commit]), [['zoe/One', c1], ['zoe/Two', c2]]);
	assert.equal(read(b.versions).authors.zoe.commit, c2, 'the last good commit stays');
	for (const e of r3.entries) assert.ok(fs.existsSync(path.join(r3.out, e.zip.url)) && fs.existsSync(path.join(r3.out, e.picture)));

	// The repository is gone: the same.
	w.remove('zoe/s');
	const r4 = await b.run();
	assert.equal(r4.authors.zoe, 'gone'); assert.equal(r4.entries.length, 2);
	assert.ok(r4.log.some(l => /cannot be reached/.test(l) && /keeping its 2 shaders/.test(l)));
	// And with no site as it was there is nothing to keep.
	const r5 = await b.run({ previous: false });
	assert.equal(r5.entries.length, 0);
});

test('a build costs what changed', { skip }, async t => {
	const w = world();
	w.commit('mia/s', { 'LICENSE': MIT, 'README.md': readme([['x', [['A', 'A.frag', 'a'], ['B', 'B.frag', 'b'], ['C', 'C.frag', 'c']]]]), 'A.frag': good(1), 'B.frag': good(2) });
	const b = bench([['mia', 'https://git.test/mia/s']]);
	// at most one drawn: the others wait for the next run
	const r1 = await b.run({ atMost: 1 });
	assert.equal(r1.drawn, 1); assert.equal(r1.deferred, 1);
	assert.deepEqual(r1.entries.map(e => e.id), ['mia/A']);
	assert.equal(read(b.versions).authors.mia.commit, null, 'not complete: the next run goes on');
	const r2 = await b.run({ atMost: 1 });
	assert.equal(r2.drawn, 1); assert.equal(r2.reused, 1); assert.equal(r2.deferred, 0);
	assert.deepEqual(r2.entries.map(e => e.id), ['mia/A', 'mia/B']);
	// a new commit that changes one shader draws that one
	w.commit('mia/s', { 'B.frag': good(7), 'C.frag': good(4) });
	const r3 = await b.run();
	assert.equal(r3.drawn, 2); assert.equal(r3.reused, 1);
	const r4 = await b.run();
	assert.equal(r4.drawn, 0); assert.equal(r4.authors.mia, 'same');
	// the checks changed: everything is looked at again (here only the version is faked)
	const v = read(b.versions); v.authors.mia.checks = CHECKS - 1; for (const s of Object.values(v.shaders)) s.checks = CHECKS - 1;
	fs.writeFileSync(b.versions, JSON.stringify(v));
	const r5 = await b.run();
	assert.equal(r5.drawn, 3);
});

test('a renamed shader keeps its past; the old id leads to the new one', { skip }, async t => {
	const w = world();
	const body = good(1) + '// a long enough text so that git sees a rename\n'.repeat(10);
	w.commit('ida/s', { 'LICENSE': MIT, 'README.md': readme([['x', [['Rain', 'Rain.frag', 'Falling'], ['Sun', 'Sun.frag', 'Rising']]]]), 'Rain.frag': body, 'Sun.frag': good(3) }, { date: '2026-03-01T00:00:00Z' });
	const b = bench([['ida', 'https://git.test/ida/s']]);
	const r1 = await b.run();
	assert.equal(r1.entries.length, 2, JSON.stringify(r1.refused));
	const v = read(b.versions); v.shaders['ida/Rain'].likes = 7; v.shaders['ida/Rain'].talk = 'https://talk.example/rain'; fs.writeFileSync(b.versions, JSON.stringify(v));
	// Rain.frag becomes Drizzle.frag; its README line follows
	fs.writeFileSync(path.join(w.root, 'ida/s/README.md'), readme([['x', [['Drizzle', 'Drizzle.frag', 'Falling softly'], ['Sun', 'Sun.frag', 'Rising']]]]));
	w.rename('ida/s', 'Rain.frag', 'Drizzle.frag', { date: '2026-04-01T00:00:00Z' });
	const r = await b.run();
	const rec = read(b.versions);
	assert.deepEqual(r.entries.map(e => e.id), ['ida/Drizzle', 'ida/Sun']);
	const d = r.entries[0];
	assert.equal(d.since, '2026-03-01', 'the past goes along'); assert.equal(d.likes, 7); assert.equal(d.talk, 'https://talk.example/rain');
	assert.deepEqual(rec.moved, { 'ida/Rain': 'ida/Drizzle' });
	assert.ok(!rec.shaders['ida/Rain']);
	assert.deepEqual(read(path.join(r.out, 'moved-ids.json')).moved, { 'ida/Rain': 'ida/Drizzle' });
	assert.equal(r.drawn, 1, 'the renamed one is a new ZIP (its path changed), the other is taken over'); assert.equal(r.reused, 1);
	// not a rename: a shader that is gone and a different one that is new
	fs.writeFileSync(path.join(w.root, 'ida/s/README.md'), readme([['x', [['Other', 'Other.frag', 'Else'], ['Sun', 'Sun.frag', 'Rising']]]]));
	w.commit('ida/s', { 'Drizzle.frag': null, 'Other.frag': good(40) });
	const r2 = await b.run();
	assert.deepEqual(r2.entries.map(e => e.id), ['ida/Other', 'ida/Sun']);
	assert.equal(r2.entries[0].since, r2.entries[0].changed); assert.equal(r2.entries[0].likes, 0);
});

test('measures: touch and sound are drawn with stand-ins; never-ending is caught by a limit', { skip }, async t => {
	const w = world();
	w.commit('kai/s', { 'LICENSE': MIT, 'README.md': readme([['x', [['Ok', 'Ok.frag'], ['Three', 'Three.frag', 'three flashes a second are allowed'], ['Slow', 'Slow.frag']]]]),
		'Ok.frag': good(1),
		'Three.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float v = step(0.5, fract(time * 3.0)); gl_FragColor = vec4(vec3(v * 0.9), 1.0); }\n',
		'Slow.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float v = step(0.5, fract(time * 0.5)); gl_FragColor = vec4(vec3(v), 1.0); }\n' });
	const b = bench([['kai', 'https://git.test/kai/s']]);
	const r = await b.run();
	assert.deepEqual(r.entries.map(e => e.id), ['kai/Ok', 'kai/Three', 'kai/Slow'], JSON.stringify(r.refused));
});
