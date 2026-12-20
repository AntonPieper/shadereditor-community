'use strict';
// What went wrong in a probe of the first build, and is held right here: each test failed before.
// Needs a Chrome except where it says it does not (set CHROME).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { build } = require('../build/build');
const { Chrome, Timeout } = require('../build/chrome');
const { oneLine } = require('../build/text');
const { world, tmp, MIT, good, readme, skip, read, bench } = require('./helpers');

const long = '// a long enough text so that git sees a rename\n'.repeat(10);
const list = items => readme([['x', items]]);
const ids = r => r.entries.map(e => e.id).sort();

/** A Chrome that sees every call: hook(name, arg, real) returns what the call returns. */
class Hooked extends Chrome {
	constructor(hook, opts = {}) { super({ timeout: 25000, ...opts }); this.hook = hook; }
	call(name, arg) { return this.hook(name, arg, () => super.call(name, arg)); }
}

test('a broken commit of one author does not stop the others, and what was listed stays', { skip }, async () => {
	const w = world();
	w.commit('a/s', { LICENSE: MIT, 'README.md': list([['One', 'One.frag']]), 'One.frag': good(1) });
	w.commit('b/s', { LICENSE: MIT, 'README.md': list([['Fine', 'Fine.frag']]), 'Fine.frag': good(2) });
	const b = bench([['aa', 'https://git.test/a/s'], ['bb', 'https://git.test/b/s']]);
	await b.run();
	w.commit('a/s', { 'README.md': list([['New', 'New.frag']]), 'One.frag': null, 'New.frag': 'void main() { broken }' });
	w.commit('b/s', { 'Fine.frag': good(3) });
	const r = await b.run();
	assert.deepEqual(ids(r), ['aa/One', 'bb/Fine']);
	assert.equal(r.authors.aa, 'failed');
	assert.ok(r.entries.find(e => e.id === 'aa/One'), 'it is still listed, with its files');
	assert.ok(fs.existsSync(path.join(r.out, r.entries[0].zip.url)));
	const v = read(b.versions);
	assert.ok(v.shaders['aa/One'], 'its record stays');
	assert.equal(v.shaders['bb/Fine'].commit, r.entries.find(e => e.id === 'bb/Fine').commit, 'the other author moved on');
	assert.ok(r.log.some(l => /^aa: .*nothing in its README is accepted.*keeping its 1 shaders/.test(l)));
});

test('an exception in one author is that author\'s failure, and nobody else\'s', { skip }, async () => {
	const w = world();
	w.commit('a/s', { LICENSE: MIT, 'README.md': list([['One', 'One.frag']]), 'One.frag': good(1) });
	w.commit('b/s', { LICENSE: MIT, 'README.md': list([['Fine', 'Fine.frag']]), 'Fine.frag': good(2) });
	const b = bench([['aa', 'https://git.test/a/s/tree/main'], ['bb', 'https://git.test/b/s']]);
	await b.run({ branches: () => ['main'] });
	// The list of branches comes back as something that is no list: nothing foresaw it.
	const r = await b.run({ branches: () => null });
	assert.equal(r.authors.aa, 'failed');
	assert.deepEqual(ids(r), ['aa/One', 'bb/Fine']);
	assert.ok(r.log.some(l => /^aa: .*unforeseen.*keeping its 1 shaders/.test(l)), r.log.join('\n'));
	assert.ok(read(b.versions).shaders['aa/One']);
});

test('a shader that is renamed and refused, or renamed and not yet drawn, keeps its old id and last good version', { skip }, async () => {
	const w = world();
	const two = (a, c) => list([[a, `${a}.frag`], ['Sun', 'Sun.frag']]);
	w.commit('c/s', { LICENSE: MIT, 'README.md': two('Rain'), 'Rain.frag': good(1) + long, 'Sun.frag': good(3) });
	const b = bench([['cc', 'https://git.test/c/s']]);
	await b.run();
	const v1 = read(b.versions); v1.shaders['cc/Rain'].likes = 4; fs.writeFileSync(b.versions, JSON.stringify(v1));
	// Renamed and broken in one commit.
	w.commit('c/s', { 'README.md': two('Drizzle'), 'Rain.frag': null, 'Drizzle.frag': good(1) + long + 'broken\n' });
	const r2 = await b.run();
	assert.deepEqual(ids(r2), ['cc/Rain', 'cc/Sun'], 'Rain is still there, under its old id');
	assert.equal(r2.entries.find(e => e.id === 'cc/Rain').likes, 4);
	assert.deepEqual(read(b.versions).moved, {});
	// Repaired: now it is renamed, and its past goes along.
	w.commit('c/s', { 'Drizzle.frag': good(1) + long });
	const r3 = await b.run();
	assert.deepEqual(ids(r3), ['cc/Drizzle', 'cc/Sun']);
	assert.equal(r3.entries.find(e => e.id === 'cc/Drizzle').likes, 4);
	assert.deepEqual(read(b.versions).moved, { 'cc/Rain': 'cc/Drizzle' });

	// Renamed while nothing may be drawn.
	w.commit('d/s', { LICENSE: MIT, 'README.md': two('Rain'), 'Rain.frag': good(1) + long, 'Sun.frag': good(3) });
	const c = bench([['dd', 'https://git.test/d/s']]);
	await c.run();
	w.commit('d/s', { 'README.md': two('Drizzle'), 'Rain.frag': null, 'Drizzle.frag': good(1) + long });
	const d2 = await c.run({ atMost: 0 });
	assert.deepEqual(ids(d2), ['dd/Rain', 'dd/Sun']);
	assert.equal(d2.deferred, 1);
	const d3 = await c.run();
	assert.deepEqual(ids(d3), ['dd/Drizzle', 'dd/Sun']);
	assert.deepEqual(read(c.versions).moved, { 'dd/Rain': 'dd/Drizzle' });

	// A to B and back to A: no A -> A.
	w.commit('e/s', { LICENSE: MIT, 'README.md': two('Rain'), 'Rain.frag': good(1) + long, 'Sun.frag': good(3) });
	const e = bench([['ee', 'https://git.test/e/s']]);
	await e.run();
	w.commit('e/s', { 'README.md': two('Drizzle'), 'Rain.frag': null, 'Drizzle.frag': good(1) + long });
	await e.run();
	assert.deepEqual(read(e.versions).moved, { 'ee/Rain': 'ee/Drizzle' });
	w.commit('e/s', { 'README.md': two('Rain'), 'Drizzle.frag': null, 'Rain.frag': good(1) + long });
	const e3 = await e.run();
	assert.deepEqual(ids(e3), ['ee/Rain', 'ee/Sun']);
	assert.deepEqual(read(e.versions).moved, { 'ee/Drizzle': 'ee/Rain' });
	assert.deepEqual(read(path.join(e3.out, 'moved-ids.json')).moved, { 'ee/Drizzle': 'ee/Rain' });
});

test('a fault of ours is no fault of the shader: one more try, then it is tried again next run', { skip }, async () => {
	const w = world();
	w.commit('f/s', { LICENSE: MIT, 'README.md': list([['Rain', 'Rain.frag'], ['Sun', 'Sun.frag']]), 'Rain.frag': good(1), 'Sun.frag': good(3) });
	const b = bench([['ff', 'https://git.test/f/s']]);
	// Chrome dies once: a fresh one draws the shader.
	let calls = 0;
	const once = new Hooked((name, arg, real) => ++calls === 1 ? Promise.reject(new Error('chrome exited')) : real());
	const r1 = await b.run({ chrome: once });
	assert.deepEqual(ids(r1), ['ff/Rain', 'ff/Sun']);
	assert.deepEqual(r1.refused, []);
	assert.equal(read(b.versions).authors.ff.commit, r1.entries[0].commit);

	// Chrome dies every time for Sun: it is not refused, not recorded, and drawn once Chrome works.
	const c = bench([['ff', 'https://git.test/f/s']]);
	const dead = new Hooked((name, arg, real) => JSON.stringify(arg.job).includes('0.33') ? Promise.reject(new Error('chrome exited')) : real());
	const r2 = await c.run({ chrome: dead });
	assert.deepEqual(r2.refused, [], 'nothing is refused for what the shader did not do');
	assert.deepEqual(ids(r2), ['ff/Rain']);
	assert.equal(read(c.versions).authors.ff.commit, null, 'the commit is not recorded: the next run looks again');
	assert.ok(r2.log.some(l => /^ff: .*ff\/Sun.*could not be drawn.*next run/.test(l)), r2.log.join('\n'));
	const r3 = await c.run();
	assert.deepEqual(ids(r3), ['ff/Rain', 'ff/Sun']);
	assert.equal(r3.drawn, 1); assert.equal(r3.reused, 1);
	assert.equal(read(c.versions).authors.ff.commit, r3.entries[0].commit);
});

test('after three shaders that do not finish, the rest of an author\'s undrawn ones is refused', { skip }, async () => {
	const w = world();
	const files = { LICENSE: MIT, 'Good.frag': good(1) };
	const items = [['Good', 'Good.frag']];
	for (let i = 1; i <= 5; i++) { files[`Hang${i}.frag`] = good(10 + i) + '// HANGS\n'; items.push([`Hang${i}`, `Hang${i}.frag`]); }
	files['README.md'] = list(items);
	w.commit('g/s', files);
	const b = bench([['gg', 'https://git.test/g/s']]);
	const chrome = new Hooked((name, arg, real) => name === 'check' && JSON.stringify(arg.job).includes('HANGS') ? Promise.reject(new Timeout('did not finish within 1 s')) : real());
	const r = await b.run({ chrome });
	assert.deepEqual(ids(r), ['gg/Good']);
	const why = id => r.refused.find(x => x.id === id).why;
	for (const n of [1, 2, 3]) assert.match(why(`gg/Hang${n}`), /much too heavy/);
	for (const n of [4, 5]) assert.match(why(`gg/Hang${n}`), /not drawn: three shaders of this author did not finish drawing/);
	assert.equal(r.drawn, 4, 'the good one and three that hang; the rest were not tried');
	assert.equal(read(b.versions).authors.gg.commit, r.entries[0].commit, 'the verdict is final for this commit');
});

test('since and changed are the day of the build, not the day of a commit', { skip }, async () => {
	const w = world();
	w.commit('h/s', { LICENSE: MIT, 'README.md': list([['Old', 'Old.frag'], ['Future', 'Future.frag']]), 'Old.frag': good(1), 'Future.frag': good(2) }, { date: '2099-01-01T00:00:00Z' });
	const b = bench([['hh', 'https://git.test/h/s']]);
	const r1 = await b.run({ today: '2026-05-05' });
	assert.deepEqual(r1.entries.map(e => [e.since, e.changed]), [['2026-05-05', '2026-05-05'], ['2026-05-05', '2026-05-05']]);
	const r2 = await b.run({ today: '2026-05-06' });
	assert.equal(r2.authors.hh, 'same'); assert.equal(r2.entries[0].since, '2026-05-05');
	w.commit('h/s', { 'Old.frag': good(9) }, { date: '1999-01-01T00:00:00Z' });
	const r3 = await b.run({ today: '2026-05-07' });
	const by = Object.fromEntries(r3.entries.map(e => [e.id, e]));
	assert.deepEqual([by['hh/Old'].since, by['hh/Old'].changed], ['2026-05-05', '2026-05-07'], 'changed is the day its files differed');
	assert.deepEqual([by['hh/Future'].since, by['hh/Future'].changed], ['2026-05-05', '2026-05-05']);
	const text = fs.readFileSync(b.versions, 'utf8');
	const r4 = await b.run({ today: '2026-05-08' });
	assert.equal(fs.readFileSync(b.versions, 'utf8'), text, 'a run that changes nothing writes the same file');
	assert.equal(r4.drawn, 0);
});

test('--out is emptied only when it is empty or a site of ours', async () => {
	const dir = tmp('community-out-');
	fs.writeFileSync(path.join(dir, 'authors.md'), '# none\n');
	const run = out => build({ authorsFile: path.join(dir, 'authors.md'), versionsFile: path.join(dir, 'versions.json'), out, today: '2026-06-01', chrome: new Chrome() });
	const mine = path.join(dir, 'mine');
	fs.mkdirSync(mine); fs.writeFileSync(path.join(mine, 'thesis.tex'), 'x');
	await assert.rejects(run(mine), /not empty.*not a site/);
	assert.ok(fs.existsSync(path.join(mine, 'thesis.tex')), 'nothing was deleted');
	await assert.rejects(run(dir), /not empty.*not a site/);
	assert.ok(fs.existsSync(path.join(dir, 'authors.md')));
	const own = path.join(dir, 'own');
	await run(own);
	fs.writeFileSync(path.join(own, 'old.txt'), 'x');
	await run(own);
	assert.ok(!fs.existsSync(path.join(own, 'old.txt')) && fs.existsSync(path.join(own, 'index.json')), 'a site of ours is built anew');
	const empty = path.join(dir, 'empty'); fs.mkdirSync(empty);
	await run(empty);
});

test('what goes to the log is one line, whatever a file is called', { skip }, async () => {
	assert.equal(oneLine('a\nb\rc\u0085d\u2028e\u202ef\u0000g'), 'a?b?c?d?e?f?g');
	assert.equal(oneLine('::error::x'), '| ::error::x');
	assert.equal(oneLine('  ##[add-mask]x'), '| ##[add-mask]x');
	assert.equal(oneLine('fine: ::not first'), 'fine: ::not first');
	const w = world();
	w.commit('i/s', { LICENSE: MIT, 'README.md': list([['Good', 'Good.frag'], ['Bad', 'b\u202ead.frag']]), 'Good.frag': good(1), 'b\u202ead.frag': good(2) });
	const b = bench([['ii', 'https://git.test/i/s']]);
	const r = await b.run();
	const bad = r.log.filter(l => /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(l));
	assert.deepEqual(bad, [], 'no line has a control or direction character');
	assert.ok(r.log.some(l => /refused ii\/b\?ad/.test(l)), r.log.join('\n'));
	for (const x of r.refused) assert.ok(!/[\u202e]/.test(x.id + x.why));
});

// ---------------------------------------------------------------- a pull request's check, as the workflow runs it
const cli = (lines, files) => {
	const dir = tmp('community-cli-');
	const authors = path.join(dir, 'authors.md'), only = path.join(dir, 'changed.txt'), summary = path.join(dir, 'summary.md');
	fs.writeFileSync(authors, lines.join('\n') + '\n'); fs.writeFileSync(only, lines.join('\n') + '\n');
	const r = spawnSync(process.execPath, [path.join(__dirname, '../build/cli.js'), '--authors', authors, '--only', only, '--out', path.join(dir, 'pr-site'),
		'--versions', '/nonexistent', '--previous', '/nonexistent', '--summary', summary, '--today', '2026-06-01'], { encoding: 'utf8', env: process.env, timeout: 300000 });
	return { status: r.status, out: r.stdout + r.stderr, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '' };
};

test('a pull request: what is wrong with the author\'s line is in the summary, and fails the check', async () => {
	const w = world();
	w.commit('p/s', { LICENSE: MIT, 'Good.frag': good(1) });   // no README
	w.commit('q/s', { LICENSE: MIT, 'README.md': list([['Good', 'Good.frag']]), 'Good.frag': good(1) });
	const bad = cli(['- [not a name!](https://git.test/q/s)']);
	assert.equal(bad.status, 1);
	assert.match(bad.summary, /the name "not a name!" must be letters, digits/);
	const folder = cli(['- [qq](https://git.test/q/s/tree/main/nope)']);
	assert.equal(folder.status, 1);
	assert.match(folder.summary, /qq.*the folder "nope" is not in the repository/);
	const readmeless = cli(['- [pp](https://git.test/p/s)']);
	assert.equal(readmeless.status, 1);
	assert.match(readmeless.summary, /pp.*there is no README\.md in the folder/);
});

test('a pull request: a refused shader among good ones is listed and does not fail it; no shader at all fails it', { skip }, async () => {
	const w = world();
	w.commit('r/s', { LICENSE: MIT, 'README.md': list([['Good', 'Good.frag'], ['Broken', 'Broken.frag']]), 'Good.frag': good(1), 'Broken.frag': 'void main() { broken }' });
	w.commit('t/s', { LICENSE: MIT, 'README.md': list([['Broken', 'Broken.frag']]), 'Broken.frag': 'void main() { broken }' });
	const some = cli(['- [rr](https://git.test/r/s)']);
	assert.equal(some.status, 0, some.out);
	assert.match(some.summary, /### Refused[\s\S]*rr\/Broken.*does not compile/);
	const none = cli(['- [tt](https://git.test/t/s)']);
	assert.equal(none.status, 1);
	assert.match(none.summary, /tt.*nothing in its README is accepted/);
	assert.match(none.summary, /### Refused[\s\S]*tt\/Broken/);
});
