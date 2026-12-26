// What went wrong in a probe of the first build, and is held right here: each test failed before.
// Needs a Chrome except where it says it does not (set CHROME).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { MovedIds } from '../format/site.ts';
import { build } from '../build/build.ts';
import { Chrome, Timeout } from '../build/chrome.ts';
import type { PageApi } from '../build/drawing.ts';
import { Loader, type Refused } from '../build/loader.ts';
import { oneLine } from '../build/text.ts';
import type { Versions } from '../build/versions.ts';
import { Bench, entryOf, good, idsOf, MIT, png, present, read, readme, skip, tmp, whyRefused, World, type BenchRun, type Files } from './helpers.ts';

const LONG = '// a long enough text so that git sees a rename\n'.repeat(10);
const BROKEN = 'void main() { broken }';

/** A README that lists the shaders of these names. */
const list = (...names: string[]): string => readme([['x', names.map(name => [name, `${name}.frag`])]]);
const sortedIds = (run: BenchRun): string[] => idsOf(run).sort();
const commitOf = (bench: Bench, author: string) => read<Versions>(bench.versions).authors[author]?.commit;

/** A Chrome that asks `fault` before every call, and fails with what it gives. */
class FaultyChrome extends Chrome {
	private readonly fault: (method: string, job: string) => Error | null;

	constructor(fault: (method: string, job: string) => Error | null) {
		super({ building: 25000, timeout: 25000 });
		this.fault = fault;
	}

	private job = '';

	override async call<Name extends keyof PageApi>(name: Name, request?: Parameters<PageApi[Name]>[0]): Promise<Awaited<ReturnType<PageApi[Name]>>> {
		if (request && 'job' in request) this.job = JSON.stringify(request.job);
		const fault = this.fault(name, this.job);
		if (fault) throw fault;
		return super.call(name, request);
	}
}

test('a broken commit of one author does not stop the others, and what was listed stays', { skip }, async () => {
	const world = new World();
	world.commit('a/s', { LICENSE: MIT, 'README.md': list('One'), 'One.frag': good(1) });
	world.commit('b/s', { LICENSE: MIT, 'README.md': list('Fine'), 'Fine.frag': good(2) });
	const bench = new Bench([['aa', 'https://git.test/a/s'], ['bb', 'https://git.test/b/s']]);
	await bench.run();
	world.commit('a/s', { 'README.md': list('New'), 'One.frag': null, 'New.frag': BROKEN });
	world.commit('b/s', { 'Fine.frag': good(3) });
	const run = await bench.run();
	assert.deepEqual(sortedIds(run), ['aa/One', 'bb/Fine']);
	assert.equal(run.authors.aa, 'failed');
	assert.ok(fs.existsSync(path.join(run.out, entryOf(run, 'aa/One').zip.url)), 'it is still listed, with its files');
	const { shaders } = read<Versions>(bench.versions);
	assert.ok(shaders['aa/One'], 'its record stays');
	assert.equal(shaders['bb/Fine']?.commit, entryOf(run, 'bb/Fine').commit, 'the other author moved on');
	assert.ok(run.log.some(line => /^aa: .*nothing in its README is accepted.*keeping its 1 shaders/.test(line)));
});

test('an exception in one author is that author\'s failure, and nobody else\'s', { skip }, async () => {
	const world = new World();
	world.commit('a/s', { LICENSE: MIT, 'README.md': list('One'), 'One.frag': good(1) });
	world.commit('b/s', { LICENSE: MIT, 'README.md': list('Fine'), 'Fine.frag': good(2) });
	const bench = new Bench([['aa', 'https://git.test/a/s/tree/main'], ['bb', 'https://git.test/b/s']]);
	await bench.run({ branches: () => ['main'] });
	// The list of branches comes back as something that is no list: nothing foresaw it.
	const noList: unknown = null;
	const run = await bench.run({ branches: () => noList as string[] });
	assert.equal(run.authors.aa, 'failed');
	assert.deepEqual(sortedIds(run), ['aa/One', 'bb/Fine']);
	assert.ok(run.log.some(line => /^aa: .*unforeseen.*keeping its 1 shaders/.test(line)), run.log.join('\n'));
	assert.ok(read<Versions>(bench.versions).shaders['aa/One']);
});

test('a shader that is renamed and refused, or renamed and not yet drawn, keeps its old id and last good version', { skip }, async t => {
	const rain = good(1) + LONG;
	const START: Files = { LICENSE: MIT, 'README.md': list('Rain', 'Sun'), 'Rain.frag': rain, 'Sun.frag': good(3) };
	const TO_DRIZZLE: Files = { 'README.md': list('Drizzle', 'Sun'), 'Rain.frag': null, 'Drizzle.frag': rain };
	const movedOf = (bench: Bench) => read<Versions>(bench.versions).moved;
	const world = new World();

	await t.test('renamed and broken in one commit', async () => {
		world.commit('c/s', START);
		const bench = new Bench([['cc', 'https://git.test/c/s']]);
		await bench.run();
		const versions = read<Versions>(bench.versions);
		present(versions.shaders['cc/Rain']).likes = 4;
		fs.writeFileSync(bench.versions, JSON.stringify(versions));
		world.commit('c/s', { ...TO_DRIZZLE, 'Drizzle.frag': `${rain}broken\n` });
		const broken = await bench.run();
		assert.deepEqual(sortedIds(broken), ['cc/Rain', 'cc/Sun'], 'Rain is still there, under its old id');
		assert.equal(entryOf(broken, 'cc/Rain').likes, 4);
		assert.deepEqual(movedOf(bench), {});
		// Repaired: now it is renamed, and its past goes along.
		world.commit('c/s', { 'Drizzle.frag': rain });
		const repaired = await bench.run();
		assert.deepEqual(sortedIds(repaired), ['cc/Drizzle', 'cc/Sun']);
		assert.equal(entryOf(repaired, 'cc/Drizzle').likes, 4);
		assert.deepEqual(movedOf(bench), { 'cc/Rain': 'cc/Drizzle' });
	});

	await t.test('renamed while nothing may be drawn', async () => {
		world.commit('d/s', START);
		const bench = new Bench([['dd', 'https://git.test/d/s']]);
		await bench.run();
		world.commit('d/s', TO_DRIZZLE);
		const waiting = await bench.run({ atMost: 0 });
		assert.deepEqual(sortedIds(waiting), ['dd/Rain', 'dd/Sun']);
		assert.equal(waiting.deferred, 1);
		const drawn = await bench.run();
		assert.deepEqual(sortedIds(drawn), ['dd/Drizzle', 'dd/Sun']);
		assert.deepEqual(movedOf(bench), { 'dd/Rain': 'dd/Drizzle' });
	});

	await t.test('A to B and back to A: no A -> A', async () => {
		world.commit('e/s', START);
		const bench = new Bench([['ee', 'https://git.test/e/s']]);
		await bench.run();
		world.commit('e/s', TO_DRIZZLE);
		await bench.run();
		assert.deepEqual(movedOf(bench), { 'ee/Rain': 'ee/Drizzle' });
		world.commit('e/s', { ...START, 'Drizzle.frag': null });
		const back = await bench.run();
		assert.deepEqual(sortedIds(back), ['ee/Rain', 'ee/Sun']);
		assert.deepEqual(movedOf(bench), { 'ee/Drizzle': 'ee/Rain' });
		assert.deepEqual(read<MovedIds>(path.join(back.out, 'moved-ids.json')).moved, { 'ee/Drizzle': 'ee/Rain' });
	});
});

test('a fault of ours is no fault of the shader: one more try, then it is tried again next run', { skip }, async () => {
	const world = new World();
	world.commit('f/s', { LICENSE: MIT, 'README.md': list('Rain', 'Sun'), 'Rain.frag': good(1), 'Sun.frag': good(3) });

	// Chrome dies once: a fresh one draws the shader.
	const lucky = new Bench([['ff', 'https://git.test/f/s']]);
	let calls = 0;
	const diesOnce = new FaultyChrome(() => ++calls === 1 ? new Error('chrome exited') : null);
	const run1 = await lucky.run({ chrome: diesOnce });
	assert.deepEqual(sortedIds(run1), ['ff/Rain', 'ff/Sun']);
	assert.deepEqual(run1.refused, []);
	assert.equal(commitOf(lucky, 'ff'), entryOf(run1, 'ff/Rain').commit);

	// Chrome dies every time for Sun: it is not refused, not recorded, and drawn once Chrome works.
	const unlucky = new Bench([['ff', 'https://git.test/f/s']]);
	const diesForSun = new FaultyChrome((_, job) => job.includes('0.33') ? new Error('chrome exited') : null);
	const run2 = await unlucky.run({ chrome: diesForSun });
	assert.deepEqual(run2.refused, [], 'nothing is refused for what the shader did not do');
	assert.deepEqual(sortedIds(run2), ['ff/Rain']);
	assert.equal(commitOf(unlucky, 'ff'), null, 'the commit is not recorded: the next run looks again');
	assert.ok(run2.log.some(line => /^ff: .*ff\/Sun.*could not be drawn.*next run/.test(line)), run2.log.join('\n'));
	const run3 = await unlucky.run();
	assert.deepEqual(sortedIds(run3), ['ff/Rain', 'ff/Sun']);
	assert.equal(run3.drawn, 1);
	assert.equal(run3.reused, 1);
	assert.equal(commitOf(unlucky, 'ff'), entryOf(run3, 'ff/Rain').commit);
});

test('after three shaders that do not finish, the rest of an author\'s undrawn ones is refused', { skip }, async () => {
	const hanging = ['Hang1', 'Hang2', 'Hang3', 'Hang4', 'Hang5'];
	const files: Files = { LICENSE: MIT, 'README.md': list('Good', ...hanging), 'Good.frag': good(1) };
	for (const [index, name] of hanging.entries()) files[`${name}.frag`] = `${good(11 + index)}// HANGS\n`;
	const world = new World();
	world.commit('g/s', files);
	const bench = new Bench([['gg', 'https://git.test/g/s']]);
	const chrome = new FaultyChrome((_, job) => job.includes('HANGS') ? new Timeout('it gives no picture within 1 s') : null);
	const run = await bench.run({ chrome });
	assert.deepEqual(sortedIds(run), ['gg/Good']);
	for (const name of hanging.slice(0, 3)) assert.match(whyRefused(run, `gg/${name}`) ?? '', /does not finish/);
	for (const name of hanging.slice(3)) assert.match(whyRefused(run, `gg/${name}`) ?? '', /not drawn: three shaders or libraries of this author did not finish, so the rest/);
	assert.equal(run.drawn, 4, 'the good one and three that hang; the rest were not tried');
	assert.equal(commitOf(bench, 'gg'), entryOf(run, 'gg/Good').commit, 'the verdict is final for this commit');
});

test('a slow shader is not refused: its picture is the last frame there is', { skip }, async () => {
	class SlowChrome extends Chrome {
		override call: Chrome['call'] = (name, request) => super.call(name, request && { ...request, latest: 0 });
	}
	const code = (time: string): string => `precision mediump float;\nuniform vec2 resolution; uniform float time;\nvoid main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, ${time}, 1.0); }\n`;
	const world = new World();
	world.commit('s/s', { LICENSE: MIT, 'README.md': list('Slow', 'Begin'), 'Slow.frag': code('time / 3.0'), 'Begin.frag': code('0.0') });
	const run = await new Bench([['ss', 'https://git.test/s/s']]).run({ chrome: new SlowChrome() });
	const pictureOf = (id: string): Buffer => fs.readFileSync(path.join(run.out, entryOf(run, id).picture));
	assert.deepEqual(pictureOf('ss/Slow'), pictureOf('ss/Begin'));
});

test('after three shaders the loader does not get to the end of, the rest of an author is not read', async () => {
	class StuckLoader extends Loader {
		reads = 0;

		override async read(entry: string): Promise<Refused> {
			this.reads++;
			return { errors: [{ file: entry, line: 0, message: 'stuck' }], count: 1, hung: true };
		}
	}
	const names = ['A', 'B', 'C', 'D', 'E'];
	const world = new World();
	world.commit('l/s', { LICENSE: MIT, 'README.md': list(...names), ...Object.fromEntries(names.map(name => [`${name}.frag`, good(1)])) });
	const loader = new StuckLoader();
	const run = await new Bench([['ll', 'https://git.test/l/s']]).run({ loader });
	assert.equal(loader.reads, 3);
	assert.match(whyRefused(run, 'll/C') ?? '', /C\.frag: stuck/);
	assert.match(whyRefused(run, 'll/D') ?? '', /not read: three shaders or libraries of this author did not finish/);
});

test('reading an author\'s shaders has the time of drawing them: what is not read keeps what is published, under its old name too', { skip }, async () => {
	let time = 0;
	class SlowLoader extends Loader {
		reads = 0;

		override read: Loader['read'] = (entry, files) => {
			this.reads++;
			time += 5 * 60_000;
			return super.read(entry, files);
		};
	}
	const world = new World();
	const names = ['A', 'B', 'C', 'D'];
	world.commit('t/s', { LICENSE: MIT, 'README.md': list(...names), ...Object.fromEntries(names.map((name, i) => [`${name}.frag`, good(i)])) });
	world.commit('u/s', { LICENSE: MIT, 'README.md': list('Good'), 'Good.frag': good(7) });
	const bench = new Bench([['tt', 'https://git.test/t/s'], ['uu', 'https://git.test/u/s']]);
	const before = await bench.run();
	assert.equal(before.entries.length, 5);

	world.commit('t/s', { 'README.md': list('A', 'B', 'C', 'E'), 'A.frag': good(20), 'C.frag': good(21), 'D.frag': null, 'E.frag': good(3), 'F.frag': good(22) });
	world.commit('u/s', { 'Good.frag': good(8) });
	const loader = new SlowLoader();
	const cut = await bench.run({ loader, now: () => time });
	assert.equal(loader.reads, 3, 'two of the first author, and the one of the other');
	assert.notEqual(entryOf(cut, 'uu/Good').zip.sha256, entryOf(before, 'uu/Good').zip.sha256);
	assert.deepEqual(cut.waiting, ['tt/C', 'tt/E']);
	assert.deepEqual(sortedIds(cut), ['tt/A', 'tt/B', 'tt/C', 'tt/D', 'uu/Good']);
	assert.equal(entryOf(cut, 'tt/C').zip.sha256, entryOf(before, 'tt/C').zip.sha256);
	assert.deepEqual([cut.refused, cut.unlisted], [[], []]);
	assert.equal(commitOf(bench, 'tt'), null);

	const whole = await bench.run();
	assert.deepEqual(sortedIds(whole), ['tt/A', 'tt/B', 'tt/C', 'tt/E', 'uu/Good']);
	assert.equal(read<Versions>(bench.versions).moved['tt/D'], 'tt/E');
	assert.deepEqual(whole.unlisted.map(({ file }) => file), ['F.frag']);
});

test('since and changed are the day of the build, not the day of a commit', { skip }, async () => {
	const daysOf = (run: BenchRun, id: string) => [entryOf(run, id).since, entryOf(run, id).changed];
	const world = new World();
	world.commit('h/s', { LICENSE: MIT, 'README.md': list('Old', 'Future'), 'Old.frag': good(1), 'Future.frag': good(2) }, { date: '2099-01-01T00:00:00Z' });
	const bench = new Bench([['hh', 'https://git.test/h/s']]);
	const run1 = await bench.run({ today: '2026-05-05' });
	for (const id of ['hh/Old', 'hh/Future']) assert.deepEqual(daysOf(run1, id), ['2026-05-05', '2026-05-05']);
	const run2 = await bench.run({ today: '2026-05-06' });
	assert.equal(run2.authors.hh, 'same');
	assert.equal(entryOf(run2, 'hh/Old').since, '2026-05-05');

	world.commit('h/s', { 'Old.frag': good(9) }, { date: '1999-01-01T00:00:00Z' });
	const run3 = await bench.run({ today: '2026-05-07' });
	assert.deepEqual(daysOf(run3, 'hh/Old'), ['2026-05-05', '2026-05-07'], 'changed is the day its files differed');
	assert.deepEqual(daysOf(run3, 'hh/Future'), ['2026-05-05', '2026-05-05']);
	const versions = fs.readFileSync(bench.versions, 'utf8');
	const run4 = await bench.run({ today: '2026-05-08' });
	assert.equal(fs.readFileSync(bench.versions, 'utf8'), versions, 'a run that changes nothing writes the same file');
	assert.equal(run4.drawn, 0);
});

test('a picture that is the initial content keeps its mipmaps where it is also an input', { skip }, async () => {
	const world = new World();
	// Without its mipmaps the picture reads as black: it is held against the same grey without a picture.
	const both = `precision mediump float;
#pragma se output initial="grey.png"
#pragma se input "grey.png" mipmap=linear
uniform sampler2D grey;
uniform sampler2D backbuffer;
uniform vec2 resolution;
void main() {
	vec2 uv = gl_FragCoord.xy / resolution;
	gl_FragColor = vec4(texture2D(grey, uv).rgb * uv.x + texture2D(backbuffer, uv).rgb * 0.0, 1.0);
}
`;
	const same = 'precision mediump float;\nuniform vec2 resolution;\nvoid main() { gl_FragColor = vec4(vec3(128.0 / 255.0) * gl_FragCoord.x / resolution.x, 1.0); }\n';
	world.commit('m/s', { LICENSE: MIT, 'README.md': list('Both', 'Same'), 'Both.frag': both, 'Same.frag': same, 'grey.png': png() });
	const run = await new Bench([['mm', 'https://git.test/m/s']]).run();
	const pictureOf = (id: string): Buffer => fs.readFileSync(path.join(run.out, entryOf(run, id).picture));
	assert.deepEqual(pictureOf('mm/Both'), pictureOf('mm/Same'));
});

test('a text, a file taken as GLSL, a kept output and drawn vertices show what they say', { skip }, async () => {
	const world = new World();
	const grey = 'precision mediump float;\nvoid main() { gl_FragColor = vec4(vec3(65.0 / 255.0), 1.0); }\n';
	const text = `#version 300 es
precision highp float;
precision highp int;
#pragma se input "letter.txt" as=text
uniform highp usampler2D letter;
out vec4 color;
void main() { color = vec4(vec3(float(texelFetch(letter, ivec2(0), 0).r) / 255.0), 1.0); }
`;
	const glsl = `precision mediump float;
#pragma se input "pass.txt" as=glsl
uniform sampler2D other;
void main() { gl_FragColor = texture2D(other, vec2(0.5)); }
`;
	const kept = `precision mediump float;
#pragma se pass size=64x64
#pragma se output keep=yes
uniform sampler2D backbuffer;
void main() { gl_FragColor = vec4(max(texture2D(backbuffer, vec2(0.5)).rgb, vec3(65.0 / 255.0)), 1.0); }
`;
	const fragment = `#version 300 es
precision mediump float;
out vec4 color;
void main() { color = vec4(vec3(65.0 / 255.0), 1.0); }
`;
	const vertex = '#version 300 es\n#pragma se draw triangles vertices=3 blend=mix\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }\n';
	const names = ['Same', 'Text', 'Glsl', 'Kept', 'Drawn'];
	world.commit('n/s', {
		LICENSE: MIT, 'README.md': list(...names), 'Same.frag': grey, 'Text.frag': text, 'letter.txt': 'A\n', 'Glsl.frag': glsl, 'pass.txt': grey,
		'Kept.frag': kept, 'Drawn.frag': fragment, 'Drawn.vert': vertex,
	});
	const run = await new Bench([['nn', 'https://git.test/n/s']]).run();
	assert.deepEqual(run.refused, []);
	const pictureOf = (id: string): Buffer => fs.readFileSync(path.join(run.out, entryOf(run, id).picture));
	for (const name of names.slice(1)) assert.deepEqual(pictureOf(`nn/${name}`), pictureOf('nn/Same'), name);
});

test('an address that leads nowhere ends the build before anything is written', async () => {
	const bench = new Bench([]);
	await assert.rejects(bench.run({ repository: 'http://git.test/list' }), /--repository: the address must be https/);
	for (const reportAt of ['https://git.test/new', 'javascript:alert("{id}")']) await assert.rejects(bench.run({ reportAt }), /--report is an https address with \{id\} in it/);
	assert.equal(fs.existsSync(bench.versions), false);
});

test('--out is emptied only when it is empty or a site of ours', async () => {
	const dir = tmp('community-out-');
	const authorsFile = path.join(dir, 'authors.md');
	fs.writeFileSync(authorsFile, '# none\n');
	const buildInto = (out: string) => build({ authorsFile, versionsFile: path.join(dir, 'versions.json'), out, today: '2026-06-01' });

	const mine = path.join(dir, 'mine');
	fs.mkdirSync(mine);
	fs.writeFileSync(path.join(mine, 'thesis.tex'), 'x');
	await assert.rejects(buildInto(mine), /not empty.*not a site/);
	assert.ok(fs.existsSync(path.join(mine, 'thesis.tex')), 'nothing was deleted');
	await assert.rejects(buildInto(dir), /not empty.*not a site/);
	assert.ok(fs.existsSync(authorsFile));

	const own = path.join(dir, 'own');
	await buildInto(own);
	fs.writeFileSync(path.join(own, 'old.txt'), 'x');
	await buildInto(own);
	assert.ok(!fs.existsSync(path.join(own, 'old.txt')), 'a site of ours is built anew');
	assert.ok(fs.existsSync(path.join(own, 'index.json')));

	const empty = path.join(dir, 'empty');
	fs.mkdirSync(empty);
	await buildInto(empty);
});

test('what goes to the log is one line, whatever a file is called', { skip }, async () => {
	assert.equal(oneLine('a\nb\rc\u0085d\u2028e\u202ef\u0000g'), 'a?b?c?d?e?f?g');
	assert.equal(oneLine('::error::x'), '| ::error::x');
	assert.equal(oneLine('  ##[add-mask]x'), '| ##[add-mask]x');
	assert.equal(oneLine('fine: ::not first'), 'fine: ::not first');

	const world = new World();
	world.commit('i/s', { LICENSE: MIT, 'README.md': list('Good', 'b\u202ead'), 'Good.frag': good(1), 'b\u202ead.frag': good(2) });
	const bench = new Bench([['ii', 'https://git.test/i/s']]);
	const run = await bench.run();
	const bad = run.log.filter(line => /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(line));
	assert.deepEqual(bad, [], 'no line has a control or direction character');
	assert.ok(run.log.some(line => /refused ii\/b\?ad/.test(line)), run.log.join('\n'));
	for (const { id, why } of run.refused) assert.ok(!(id + why).includes('\u202e'));
});

// ---------------------------------------------------------------- a pull request's check, as the workflow runs it
/** Run the command on one changed line of authors.md. */
function propose(line: string) {
	const dir = tmp('community-cli-');
	const authors = path.join(dir, 'authors.md');
	const only = path.join(dir, 'changed.txt');
	const summary = path.join(dir, 'summary.md');
	fs.writeFileSync(authors, `${line}\n`);
	fs.writeFileSync(only, `${line}\n`);
	const { status, stdout, stderr } = spawnSync(process.execPath, [
		path.join(import.meta.dirname, '../build/cli.ts'), '--authors', authors, '--only', only, '--out', path.join(dir, 'pr-site'),
		'--versions', '/nonexistent', '--previous', '/nonexistent', '--summary', summary, '--today', '2026-06-01',
	], { encoding: 'utf8', timeout: 300_000 });
	return { status, out: stdout + stderr, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
}

test('a pull request: what is wrong with the author\'s line is in the summary, and fails the check', () => {
	const world = new World();
	world.commit('p/s', { LICENSE: MIT, 'Good.frag': good(1) });   // no README
	world.commit('q/s', { LICENSE: MIT, 'README.md': list('Good'), 'Good.frag': good(1) });
	const bad = propose('- [not a name!](https://git.test/q/s)');
	assert.equal(bad.status, 1);
	assert.match(bad.summary, /the name "not a name!" must be letters, digits/);
	const folder = propose('- [qq](https://git.test/q/s/tree/main/nope)');
	assert.equal(folder.status, 1);
	assert.match(folder.summary, /qq.*the folder "nope" is not in the repository/);
	const noReadme = propose('- [pp](https://git.test/p/s)');
	assert.equal(noReadme.status, 1);
	assert.match(noReadme.summary, /pp.*there is no README\.md in the folder/);
});

test('a pull request: a refused shader among good ones is listed and does not fail it; no shader at all fails it', { skip }, () => {
	const world = new World();
	world.commit('r/s', { LICENSE: MIT, 'README.md': list('Good', 'Broken'), 'Good.frag': good(1), 'Broken.frag': BROKEN });
	world.commit('t/s', { LICENSE: MIT, 'README.md': list('Broken'), 'Broken.frag': BROKEN });
	const some = propose('- [rr](https://git.test/r/s)');
	assert.equal(some.status, 0, some.out);
	assert.match(some.summary, /### Refused[\s\S]*rr\/Broken.*does not compile/);
	const none = propose('- [tt](https://git.test/t/s)');
	assert.equal(none.status, 1);
	assert.match(none.summary, /tt.*nothing in its README is accepted/);
	assert.match(none.summary, /### Refused[\s\S]*tt\/Broken/);
});

test('a first frame has the time for building, and what follows it has not', { skip }, async () => {
	const world = new World();
	world.commit('b/s', { LICENSE: MIT, 'README.md': list('Good'), 'Good.frag': good(1) });
	// No picture is there within 1 ms, so the refusal says that opening, which took longer, was waited for.
	const run = await new Bench([['bb', 'https://git.test/b/s']]).run({ building: 60_000, timeout: 1 });
	assert.match(whyRefused(run, 'bb/Good') ?? '', /does not finish: it gives no picture within 0\.001 s after its first frame/);
});

test('a shader that hangs only at the second size is refused', { skip }, async () => {
	const world = new World();
	const square = 'precision mediump float;\nuniform vec2 resolution;\nvoid main() {\n\tint n = resolution.x == resolution.y ? 2000000000 : 1;\n\tfloat a = 0.0;\n\tfor (int i = 0; i < 2000000000; i++) { if (i >= n) break; a += sin(float(i) * resolution.x); }\n\tgl_FragColor = vec4(a);\n}\n';
	world.commit('s/s', { LICENSE: MIT, 'README.md': list('Square'), 'Square.frag': square });
	const run = await new Bench([['ss', 'https://git.test/s/s']]).run({ timeout: 25000 });
	assert.match(whyRefused(run, 'ss/Square') ?? '', /does not finish: it gives no picture within 25 s after its first frame/);
});

test('Chrome dying after the first frame is not the shader\'s fault', { skip }, async () => {
	const world = new World();
	world.commit('c/s', { LICENSE: MIT, 'README.md': list('Good'), 'Good.frag': good(1) });
	let hasDied = false;
	class DiesBetween extends Chrome {
		override async call<Name extends keyof PageApi>(name: Name, request?: Parameters<PageApi[Name]>[0]): Promise<Awaited<ReturnType<PageApi[Name]>>> {
			if (name === 'pictures' && !hasDied) {
				hasDied = true;
				this.close();   // the next call is answered by a fresh Chrome, which has nothing open
			}
			return super.call(name, request);
		}
	}
	const run = await new Bench([['cc', 'https://git.test/c/s']]).run({ chrome: new DiesBetween() });
	assert.ok(hasDied);
	assert.deepEqual(sortedIds(run), ['cc/Good']);
	assert.deepEqual(run.refused, []);
});
