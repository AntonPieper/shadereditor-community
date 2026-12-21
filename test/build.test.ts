// The whole build, on git repositories made here (see helpers.ts): clone, README, checks in Chrome,
// pictures, ZIPs, index, pages, versions. Needs a Chrome (set CHROME if there is none on the PATH).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { RunFile } from '../format/run.ts';
import type { Index, ListPage, MovedIds, SearchFile } from '../format/site.ts';
import { CHECKS } from '../build/checks.ts';
import type { Versions } from '../build/versions.ts';
import { Bench, entryOf, good, idsOf, MIT, png, present, read, readme, skip, whyRefused, World, type Files } from './helpers.ts';

/** Every file below a folder, by its path. */
function tree(dir: string): Map<string, Buffer> {
	const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(rel => fs.statSync(path.join(dir, rel)).isFile());
	return new Map(files.map(rel => [rel, fs.readFileSync(path.join(dir, rel))]));
}

/** The names in a ZIP's directory. */
function zipNames(zip: Buffer): string[] {
	const end = zip.length - 22;
	const count = zip.readUInt16LE(end + 10);
	const names: string[] = [];
	let at = zip.readUInt32LE(end + 16);
	for (let i = 0; i < count; i++) {
		const length = zip.readUInt16LE(at + 28);
		names.push(zip.toString('utf8', at + 46, at + 46 + length));
		at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
	}
	return names;
}

const ANNA: Files = {
	LICENSE: MIT,
	'README.md': `${readme([
		['Wallpapers', [['Good', 'Good.frag', 'A good one.'], ['Tex', 'Tex/', 'Reads a picture and a file'], ['Sensors', 'Sensors.frag', 'Tilt, listen, clock, battery']]],
		['Inputs', [['Touchy', 'Touchy.frag', 'Touch it'], ['Multi', 'Multi/', 'Two passes']]],
		['Refused', [
			['Broken', 'Broken.frag'], ['Open', 'Open.frag'], ['Black', 'Black.frag'], ['Strobe', 'Strobe.frag'], ['<b>Html</b>', 'Html.frag'], ['Leave', 'Leave.frag'], ['Hidden', 'Hidden.frag'],
			['Case', 'Case.frag'], ['Link', 'Link.frag'], ['Linked', 'Linked.frag'], ['Many', 'Many.frag'], ['Big', 'Big.frag'], ['Forever', 'Forever.frag'],
			['Pass', 'Pass.frag'], ['Missing', 'Missing.frag'],
		]],
	])}\nNot listed: [Draft](Draft.frag)\n`,
	'Good.frag': good(1),
	'Draft.frag': 'void main() { nonsense }',
	'Tex/main.frag': `precision mediump float;
#include "inc.glsl"
#pragma se input "tex.png"
uniform sampler2D tex;
uniform vec2 resolution;
void main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = texture2D(tex, uv) * f() * vec4(uv, 1.0, 1.0); }
`,
	'Tex/inc.glsl': 'float f() { return 1.0; }\n',
	'Tex/tex.png': png(),
	'Touchy.frag': `precision mediump float;
uniform vec2 resolution; uniform vec2 touch; uniform float time;
void main() { vec2 uv = gl_FragCoord.xy / resolution; float d = distance(gl_FragCoord.xy, touch) / 400.0; gl_FragColor = vec4(uv, 0.5 + 0.5 * sin(time + d), 1.0); }
`,
	'Multi/main.frag': `precision mediump float;
#pragma se input "back.frag"
uniform sampler2D back;
uniform vec2 resolution;
void main() { gl_FragColor = texture2D(back, gl_FragCoord.xy / resolution).bgra; }
`,
	'Multi/back.frag': good(5),
	'Sensors.frag': `precision mediump float;
uniform vec2 resolution; uniform vec3 gravity; uniform float micAmplitude; uniform vec3 daytime; uniform float battery;
void main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = vec4(uv.x + gravity.x * 0.01, micAmplitude + uv.y, daytime.x / 24.0, battery); }
`,
	'Broken.frag': 'precision mediump float;\nvoid main() {\n\tgl_FragColor = vec4(undefinedvar);\n}\n',
	'Open.frag': '#include "m/0.glsl"\nvoid main() {\n\tgl_FragColor = vec4(1.0);\n',
	'Black.frag': 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }\n',
	'Strobe.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float v = step(0.5, fract(time * 5.0)); gl_FragColor = vec4(vec3(v), 1.0); }\n',
	'Html.frag': good(2),
	'Leave.frag': '#include "../x.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'Hidden.frag': '#include ".h.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'.h.glsl': '// hidden\n',
	'Case.frag': '#include "A.glsl"\n#include "a.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'A.glsl': '// 1\n',
	'a.glsl': '// 2\n',
	'Link.frag': { link: 'Good.frag' },
	'Linked.frag': '#include "lib/x.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	lib: { link: '/tmp' },
	'Many.frag': `${Array.from({ length: 70 }, (_, i) => `#include "m/${i}.glsl"`).join('\n')}\nvoid main() { gl_FragColor = vec4(1.0); }\n`,
	'Big.frag': '#include "big.glsl"\nvoid main() { gl_FragColor = vec4(1.0); }\n',
	'big.glsl': Buffer.from(`// ${'x'.repeat(4 * 1024 * 1024 + 10)}\n`),
	'Forever.frag': 'precision mediump float;\nuniform float time;\nvoid main() { float a = 0.0; for (int i = 0; i < 2000000000; i++) { a += sin(float(i) * time); } gl_FragColor = vec4(a); }\n',
	'Pass.frag': 'precision mediump float;\n#pragma se input "Nowhere.png"\nuniform sampler2D t;\nvoid main() { gl_FragColor = texture2D(t, vec2(0.5)); }\n',
};
for (let i = 0; i < 70; i++) ANNA[`m/${i}.glsl`] = `// ${i}\n`;

test('a build from local repositories: what is listed, what is refused, and why', { skip }, async t => {
	const world = new World();
	world.commit('anna/shaders', ANNA, { date: '2026-02-01T10:00:00Z' });
	world.commit('bob/shaders', { 'README.md': readme([['x', [['Good', 'Good.frag', 'No licence anywhere']]]]), 'Good.frag': good(3) });
	const bench = new Bench([['anna', 'https://git.test/anna/shaders'], ['bob', 'https://git.test/bob/shaders']]);
	const addresses = { repository: 'https://git.test/list/', reportAt: 'https://git.test/list/new?title={id}' };
	const run = await bench.run({ timeout: 25000, ...addresses });
	const inSite = (rel: string): string => path.join(run.out, rel);

	await t.test('what is accepted, in the README\'s order', () => {
		assert.deepEqual(idsOf(run), ['anna/Good', 'anna/Tex', 'anna/Sensors', 'anna/Touchy', 'anna/Multi']);
		assert.equal(run.authors.bob, 'failed');
	});

	await t.test('each refusal has a sentence the author understands', () => {
		const sentences: [string, RegExp][] = [
			['Broken', /does not compile: Broken\.frag:3: .*undefinedvar/],   // at the line the author wrote
			['Open', /does not compile: Open\.frag:3: .*syntax error/],   // one line past its end, for a driver
			['Black', /flat colour \(black\) at every moment tried/],
			['Strobe', /flashes: .*5\.0 times a second.* at most 3/],
			['Html', /no HTML/],
			['Leave', /Leave\.frag:1: Path leaves the project folder: \.\.\/x\.glsl/],
			['Hidden', /starts with a dot/],
			['Case', /ZIP could not be imported.*differ only by case/],
			['Link', /symbolic link/],
			['Linked', /symbolic link/],
			['Many', /Many\.frag:64: .*more than the limit of 64 files/],
			['Big', /larger than 4 MiB/],
			['Forever', /much too heavy: .*within 25 s/],
			['Pass', /Pass\.frag:2: File not found: Nowhere\.png/],
		];
		for (const [name, sentence] of sentences) assert.match(whyRefused(run, `anna/${name}`) ?? '', sentence);
		assert.equal(whyRefused(run, 'anna/Draft'), undefined, 'what the README does not name is not looked at');
		assert.equal(whyRefused(run, 'anna/Missing'), undefined, 'a link to nothing is no shader');
		assert.ok(run.log.some(line => /bob: there is no README|bob: nothing in its README is accepted/.test(line)));
		assert.match(whyRefused(run, 'bob/Good') ?? '', /no licence/);
	});

	await t.test('groups come from the code', () => {
		const groups = Object.fromEntries(run.entries.map(entry => [entry.id, entry.groups]));
		assert.deepEqual(groups['anna/Good'], ['wallpaper'], 'under "Wallpapers", and the rule does not object');
		assert.deepEqual(groups['anna/Tex'], ['wallpaper']);
		assert.deepEqual(groups['anna/Touchy'], ['touch'], 'not under "Wallpapers": the rule alone does not make one');
		assert.deepEqual(groups['anna/Multi'], ['multipass']);
		assert.deepEqual(groups['anna/Sensors'], ['tilt', 'sound', 'clock', 'phone'], 'under "Wallpapers", but it listens: the rule objects');
	});

	await t.test('subjects come from the heading, and the report tells the author what there is', () => {
		const subjects = Object.fromEntries(run.entries.map(entry => [entry.id, [entry.subject, entry.folder]]));
		assert.deepEqual(subjects, {
			'anna/Good': ['wallpapers', 'Good'], 'anna/Tex': ['wallpapers', 'Tex'],
			'anna/Sensors': [null, 'Sensors'], 'anna/Touchy': [null, 'Touchy'], 'anna/Multi': [null, 'Multi'],
		});
		const note = (id: string): string => run.notes.find(({ why }) => why.startsWith(id))?.why ?? '';
		assert.match(note('anna/Sensors'), /cannot be a wallpaper/);
		assert.match(note('anna/Touchy'), /"Inputs" is none of Wallpapers, Touch & tilt, First steps, Patterns, 3D, Simulations/);
		assert.equal(note('anna/Good'), '');
		assert.equal(read<Index>(inSite('index.json')).subjects.wallpapers, 2);
		assert.equal(read<ListPage>(inSite('lists/in-wallpapers-name-1.json')).total, 2);
		assert.equal(read<ListPage>(inSite('lists/in-3d-new-1.json')).total, 0, 'an empty subject has its first page');
	});

	await t.test('the site: index, pages, search, pictures, ZIPs, licences', () => {
		const index = read<Index>(inSite('index.json'));
		assert.equal(index.version, 1);
		assert.equal(index.moved, null);
		assert.equal(index.add, 'https://git.test/list#add-your-shaders');
		assert.equal(index.report, 'https://git.test/list/new?title={id}');
		assert.equal(index.shaders, 5);
		assert.equal(index.groups.multipass, 1);
		assert.deepEqual(index.picks.map(pick => [pick.heading, pick.shaders.map(shader => shader.id)]), [['Mine', ['anna/Good']]], 'a pick that leads nowhere is left out');

		const page = read<ListPage>(inSite('lists/by-anna-1.json'));
		assert.deepEqual([page.page, page.pages, page.total], [1, 1, 5]);
		const entry = present(page.shaders[0]);
		const withPicture = present(page.shaders[1]);
		assert.deepEqual(Object.keys(entry), ['id', 'name', 'line', 'author', 'repository', 'commit', 'code', 'entry', 'licence', 'licenceText', 'groups', 'subject', 'folder', 'passes', 'picture', 'square', 'run', 'zip', 'likes', 'dislikes', 'comments', 'opens', 'talk', 'since', 'changed', 'was']);
		assert.equal(entry.licence, 'MIT');
		assert.equal(entry.repository, 'https://git.test/anna/shaders');
		assert.equal(entry.since, '2026-06-01', 'the day of the build, not of the commit (2026-02-01)');
		assert.equal(entry.talk, null);
		assert.equal(entry.likes, 0);
		for (const rel of [entry.picture, entry.square, present(entry.run), entry.zip.url, entry.licenceText]) {
			assert.ok(!/^[a-z]+:|^\//.test(rel) && fs.existsSync(inSite(rel)), `${rel} is relative and there`);
		}

		const bytes = (rel: string): Buffer => fs.readFileSync(inSite(rel));
		assert.equal(bytes(entry.picture).toString('latin1', 8, 12), 'WEBP');
		assert.equal(bytes(entry.square).toString('latin1', 8, 12), 'WEBP');
		const zip = bytes(entry.zip.url);
		assert.equal(zip.length, entry.zip.bytes);
		assert.deepEqual(zipNames(zip), ['Good.frag', 'LICENSE']);
		assert.equal(entry.entry, 'Good.frag', 'the file that runs, as the ZIP has it');
		assert.deepEqual(zipNames(bytes(withPicture.zip.url)), ['LICENSE', 'Tex/inc.glsl', 'Tex/main.frag', 'Tex/tex.png']);

		const search = read<SearchFile>(inSite('search.json'));
		assert.equal(search.shaders.length, 5);
		assert.deepEqual(search.shaders[0], ['anna/Good', 'Good', 'A good one.', 'anna', entry.square, 'wallpapers', 'Good', ['wallpaper']]);

		const job = read<RunFile>(inSite(present(withPicture.run)));
		assert.deepEqual([job.version, job.plan.programs.map(({ file }) => file), job.pictures.map(picture => picture.path)], [2, ['Tex/main.frag'], ['Tex/tex.png']]);
		assert.match(present(job.plan.programs[0]).lines.join('\n'), /float f\(\)/, 'what it includes is in it');

		assert.ok(!fs.existsSync(inSite('index.html')), 'the pages are made afterwards, from these files');
		assert.deepEqual(read(inSite('moved-ids.json')), { version: 1, moved: {} });
		for (const list of ['new', 'popular', 'multipass', 'wallpaper']) assert.ok(fs.existsSync(inSite(`lists/${list}-1.json`)), list);
	});

	await t.test('versions.json: one line for each author and shader', () => {
		const text = fs.readFileSync(bench.versions, 'utf8');
		const versions = read<Versions>(bench.versions);
		assert.equal(versions.authors.anna?.checks, CHECKS);
		assert.equal(versions.authors.bob?.commit, null);
		assert.deepEqual(Object.keys(versions.shaders), ['anna/Good', 'anna/Multi', 'anna/Sensors', 'anna/Tex', 'anna/Touchy']);
		assert.equal(text.split('\n').filter(line => line.startsWith('"anna/')).length, 5);
	});

	await t.test('a second run changes nothing, and draws nothing', async () => {
		const versions = fs.readFileSync(bench.versions, 'utf8');
		const second = await bench.run(addresses);
		assert.equal(second.authors.anna, 'same');
		assert.equal(second.drawn, 0);
		assert.equal(fs.readFileSync(bench.versions, 'utf8'), versions);
		const before = tree(run.out);
		const after = tree(second.out);
		assert.deepEqual([...after.keys()], [...before.keys()]);
		for (const [rel, bytes] of before) assert.ok(bytes.equals(present(after.get(rel))), `${rel} is the same`);
	});
});

test('a newer commit that fails keeps the old one; a shader that is refused keeps its last good version', { skip }, async () => {
	const world = new World();
	const first = world.commit('zoe/s', {
		LICENSE: MIT,
		'README.md': readme([['x', [['One', 'One.frag', 'first'], ['Two', 'Two.frag', 'second']]]]),
		'One.frag': good(1),
		'Two.frag': good(2),
	});
	const bench = new Bench([['zoe', 'https://git.test/zoe/s']]);
	const run1 = await bench.run();
	assert.equal(run1.drawn, 2);

	// One shader breaks, the other changes: the second moves on, the first stays as it was.
	const second = world.commit('zoe/s', { 'One.frag': 'void main() { broken }', 'Two.frag': good(9) });
	const run2 = await bench.run();
	assert.equal(run2.drawn, 2);
	assert.equal(run2.reused, 0);
	assert.equal(entryOf(run2, 'zoe/One').commit, first);
	assert.equal(entryOf(run2, 'zoe/Two').commit, second);
	assert.match(present(run2.refused[0]).why, /does not compile/);
	assert.equal(read<Versions>(bench.versions).authors.zoe?.commit, second);

	// The README goes: the author fails as a whole and everything stays.
	world.commit('zoe/s', { 'README.md': null });
	const run3 = await bench.run();
	assert.equal(run3.authors.zoe, 'failed');
	assert.deepEqual(run3.entries.map(entry => [entry.id, entry.commit]), [['zoe/One', first], ['zoe/Two', second]]);
	assert.equal(read<Versions>(bench.versions).authors.zoe?.commit, second, 'the last good commit stays');
	for (const entry of run3.entries) {
		assert.ok(fs.existsSync(path.join(run3.out, entry.zip.url)));
		assert.ok(fs.existsSync(path.join(run3.out, entry.picture)));
	}

	// The repository is gone: the same.
	world.remove('zoe/s');
	const run4 = await bench.run();
	assert.equal(run4.authors.zoe, 'gone');
	assert.equal(run4.entries.length, 2);
	assert.ok(run4.log.some(line => /cannot be reached/.test(line) && /keeping its 2 shaders/.test(line)));
	// And with no site as it was there is nothing to keep.
	const run5 = await bench.run({ fresh: true });
	assert.equal(run5.entries.length, 0);
});

test('a build costs what changed', { skip }, async () => {
	const world = new World();
	world.commit('mia/s', {
		LICENSE: MIT,
		'README.md': readme([['x', [['A', 'A.frag', 'a'], ['B', 'B.frag', 'b'], ['C', 'C.frag', 'c']]]]),
		'A.frag': good(1),
		'B.frag': good(2),
	});
	const bench = new Bench([['mia', 'https://git.test/mia/s']]);

	// At most one drawn: the others wait for the next run.
	const run1 = await bench.run({ atMost: 1 });
	assert.equal(run1.drawn, 1);
	assert.equal(run1.deferred, 1);
	assert.deepEqual(idsOf(run1), ['mia/A']);
	assert.equal(read<Versions>(bench.versions).authors.mia?.commit, null, 'not complete: the next run goes on');
	const run2 = await bench.run({ atMost: 1 });
	assert.equal(run2.drawn, 1);
	assert.equal(run2.reused, 1);
	assert.equal(run2.deferred, 0);
	assert.deepEqual(idsOf(run2), ['mia/A', 'mia/B']);

	// A new commit that changes one shader and adds one draws those.
	world.commit('mia/s', { 'B.frag': good(7), 'C.frag': good(4) });
	const run3 = await bench.run();
	assert.equal(run3.drawn, 2);
	assert.equal(run3.reused, 1);
	const run4 = await bench.run();
	assert.equal(run4.drawn, 0);
	assert.equal(run4.authors.mia, 'same');

	// The checks changed: everything is looked at again (here only the version is faked).
	const versions = read<Versions>(bench.versions);
	for (const record of [present(versions.authors.mia), ...Object.values(versions.shaders)]) record.checks = CHECKS - 1;
	fs.writeFileSync(bench.versions, JSON.stringify(versions));
	const run5 = await bench.run();
	assert.equal(run5.drawn, 3);
});

test('another loader reads every shader again, and draws those of which it says something else', { skip }, async () => {
	const world = new World();
	world.commit('lea/s', { LICENSE: MIT, 'README.md': readme([['x', [['A', 'A.frag', 'a'], ['B', 'B.frag', 'b']]]]), 'A.frag': good(1), 'B.frag': good(2) });
	const bench = new Bench([['lea', 'https://git.test/lea/s']]);
	const run1 = await bench.run();
	const recorded = fs.readFileSync(bench.versions, 'utf8');
	const readByAnother = () => {
		const versions = read<Versions>(bench.versions);
		present(versions.authors.lea).loader = 'another';
		fs.writeFileSync(bench.versions, JSON.stringify(versions));
	};

	readByAnother();
	const run2 = await bench.run();
	assert.deepEqual([run2.authors.lea, run2.drawn, run2.reused], ['built', 0, 2]);
	assert.equal(fs.readFileSync(bench.versions, 'utf8'), recorded, 'nothing is different but which loader it was');
	for (const [rel, bytes] of tree(run1.out)) assert.ok(bytes.equals(fs.readFileSync(path.join(run2.out, rel))), `${rel} is the same`);

	// What it said of A was something else.
	readByAnother();
	const { run } = entryOf(run2, 'lea/A');
	const file = path.join(run2.out, present(run));
	const now = fs.readFileSync(file, 'utf8');
	const other = now.replace('"steps":1', '"steps":2');
	assert.notEqual(other, now);
	fs.writeFileSync(file, other);
	const run3 = await bench.run();
	assert.deepEqual([run3.drawn, run3.reused], [1, 1]);
	assert.equal(fs.readFileSync(path.join(run3.out, present(run)), 'utf8'), now);
	assert.equal(entryOf(run3, 'lea/A').changed, '2026-06-01');
});

test('a renamed shader keeps its past; the old id leads to the new one', { skip }, async () => {
	const world = new World();
	const rain = `${good(1)}${'// a long enough text so that git sees a rename\n'.repeat(10)}`;
	const list = (name: string, line: string) => readme([['x', [[name, `${name}.frag`, line], ['Sun', 'Sun.frag', 'Rising']]]]);
	world.commit('ida/s', { LICENSE: MIT, 'README.md': list('Rain', 'Falling'), 'Rain.frag': rain, 'Sun.frag': good(3) }, { date: '2026-03-01T00:00:00Z' });
	const bench = new Bench([['ida', 'https://git.test/ida/s']]);
	const run1 = await bench.run();
	assert.equal(run1.entries.length, 2, JSON.stringify(run1.refused));
	const versions = read<Versions>(bench.versions);
	Object.assign(present(versions.shaders['ida/Rain']), { likes: 7, talk: 'https://talk.example/rain' });
	fs.writeFileSync(bench.versions, JSON.stringify(versions));

	// Rain.frag becomes Drizzle.frag; its README line follows.
	fs.writeFileSync(path.join(world.root, 'ida/s/README.md'), list('Drizzle', 'Falling softly'));
	world.rename('ida/s', 'Rain.frag', 'Drizzle.frag', { date: '2026-04-01T00:00:00Z' });
	const run2 = await bench.run({ today: '2026-07-01' });
	const records = read<Versions>(bench.versions);
	assert.deepEqual(idsOf(run2), ['ida/Drizzle', 'ida/Sun']);
	const drizzle = entryOf(run2, 'ida/Drizzle');
	assert.equal(drizzle.since, '2026-06-01', 'the past goes along');
	assert.equal(drizzle.likes, 7);
	assert.equal(drizzle.talk, 'https://talk.example/rain');
	assert.deepEqual(records.moved, { 'ida/Rain': 'ida/Drizzle' });
	assert.ok(!records.shaders['ida/Rain']);
	assert.deepEqual(read<MovedIds>(path.join(run2.out, 'moved-ids.json')).moved, { 'ida/Rain': 'ida/Drizzle' });
	assert.equal(run2.drawn, 1, 'the renamed one is a new ZIP (its path changed), the other is taken over');
	assert.equal(run2.reused, 1);

	// Not a rename: a shader that is gone and a different one that is new.
	world.commit('ida/s', { 'README.md': list('Other', 'Else'), 'Drizzle.frag': null, 'Other.frag': good(40) });
	const run3 = await bench.run();
	assert.deepEqual(idsOf(run3), ['ida/Other', 'ida/Sun']);
	const other = entryOf(run3, 'ida/Other');
	assert.equal(other.since, other.changed);
	assert.equal(other.likes, 0);
});

test('measures: touch and sound are drawn with stand-ins; never-ending is caught by a limit', { skip }, async () => {
	const blinking = (colour: string) => `precision mediump float;\nuniform float time;\nvoid main() { ${colour} }\n`;
	const world = new World();
	world.commit('kai/s', {
		LICENSE: MIT,
		'README.md': readme([['x', [['Ok', 'Ok.frag'], ['Three', 'Three.frag', 'three flashes a second are allowed'], ['Slow', 'Slow.frag']]]]),
		'Ok.frag': good(1),
		'Three.frag': blinking('float v = step(0.5, fract(time * 3.0)); gl_FragColor = vec4(vec3(v * 0.9), 1.0);'),
		'Slow.frag': blinking('float v = step(0.5, fract(time * 0.5)); gl_FragColor = vec4(vec3(v), 1.0);'),
	});
	const bench = new Bench([['kai', 'https://git.test/kai/s']]);
	const run = await bench.run();
	assert.deepEqual(idsOf(run), ['kai/Ok', 'kai/Three', 'kai/Slow'], JSON.stringify(run.refused));
});

test('code: the file that runs at its commit, also for what is taken over without drawing', { skip }, async () => {
	const world = new World();
	const commit = world.commit('zed/s', {
		LICENSE: MIT,
		'glsl/README.md': readme([['x', [['A', 'A.frag', 'a'], ['Dir', 'Dir/main.frag', 'd']]]]),
		'glsl/A.frag': good(1),
		'glsl/Dir/main.frag': good(2),
	});
	const bench = new Bench([['zed', 'https://git.test/zed/s/tree/main/glsl'], ['yan', 'https://git.test/yan/s']]);
	world.commit('yan/s', { LICENSE: MIT, 'README.md': readme([['x', [['B', 'B.frag', 'b']]]]), 'B.frag': good(3) });
	const first = await bench.run();
	const base = `https://git.test/zed/s/blob/${commit}/glsl`;
	assert.equal(entryOf(first, 'zed/A').code, `${base}/A.frag`);
	assert.equal(entryOf(first, 'zed/Dir').code, `${base}/Dir/main.frag`);
	assert.equal(entryOf(first, 'yan/B').code, null, 'no marker, a host that is not known');

	// A site from before there was a `code`: the records have what is needed, nothing is drawn again.
	const older = path.join(first.out, 'lists');
	for (const name of fs.readdirSync(older)) {
		const file = path.join(older, name);
		fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"code":(null|"[^"]*"),/g, ''));
	}
	const second = await bench.run();
	assert.equal(second.drawn, 0);
	assert.equal(entryOf(second, 'zed/A').code, `${base}/A.frag`);
	const listed = read<{ shaders: { id: string; code: string | null }[] }>(path.join(second.out, 'lists/by-zed-1.json'));
	assert.deepEqual(listed.shaders.map(({ code }) => code), [`${base}/A.frag`, `${base}/Dir/main.frag`]);
});
