// hidden.md: the script that sets it (build/hidden.ts), and what a build does with it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { AllFile, Index, ListPage, MovedIds, SearchFile } from '../format/site.ts';
import { awayIds, hide, parseHidden, setHidden } from '../build/hidden.ts';
import { formatVersions, type Versions } from '../build/versions.ts';
import { Bench, entryOf, good, idsOf, MIT, present, read, readme, skip, tmp, World } from './helpers.ts';

const REPORT = 'https://github.com/o/r/issues/7';

/** hidden.md and versions.json that know these ids. */
function place(ids: string[], hidden = ''): { file: string; versions: string } {
	const dir = tmp('community-hidden-');
	const shaders = Object.fromEntries(ids.map(id => [id, { author: 'a' }])) as unknown as Versions['shaders'];
	fs.writeFileSync(path.join(dir, 'versions.json'), formatVersions({ authors: {}, shaders, libraries: {}, moved: {} }));
	fs.writeFileSync(path.join(dir, 'hidden.md'), hidden);
	return { file: path.join(dir, 'hidden.md'), versions: path.join(dir, 'versions.json') };
}

test('a line holds an id, which may hold blanks, and the address of the report, if there is one', () => {
	const text = `# Hidden\nWords. - not a line\n- a/Rain ${REPORT}\n- a/Game of Life\n\t* a/Rain 2   ${REPORT}  \n`;
	assert.deepEqual([...parseHidden(text)], [['a/Rain', REPORT], ['a/Game of Life', null], ['a/Rain 2', REPORT]]);
});

test('hide and show; two ids that differ only in how they end are two', () => {
	const { file, versions } = place(['a/Rain', 'a/Rain2', 'a/Rain 2', 'a/Ra']);
	const say = (on: boolean, title: string) => hide(on, title, REPORT, file, versions);
	assert.equal(say(true, 'Report: a/Rain'), 'hidden');
	assert.equal(say(true, 'Report: a/Rain2'), 'hidden');
	assert.equal(say(true, 'Report: a/Rain 2'), 'hidden');
	assert.equal(say(true, 'Report: a/Rain'), 'same');
	assert.deepEqual([...parseHidden(fs.readFileSync(file, 'utf8')).keys()], ['a/Rain', 'a/Rain2', 'a/Rain 2']);
	assert.equal(say(false, 'Report: a/Rain'), 'shown');
	assert.deepEqual([...parseHidden(fs.readFileSync(file, 'utf8')).keys()], ['a/Rain2', 'a/Rain 2']);
	assert.equal(say(false, 'Report: a/Rain'), 'unknown', 'it was not hidden');
	assert.equal(say(false, 'Report: a/Ra'), 'unknown', 'a start of another id is nothing');
	assert.equal(say(true, 'Report: a/Rai'), 'unknown');
	assert.equal(say(true, 'Report: a/Rain '.trimEnd() + '\u200b'), 'unknown');
});

test('an id that the list does not know changes nothing; a line of an id that is gone may go', () => {
	const { file, versions } = place(['a/Rain'], `- b/Gone ${REPORT}\n`);
	const before = fs.readFileSync(file, 'utf8');
	for (const title of ['Report: nobody/Nothing', 'Report: ', 'Report:a/Rain', 'a/Rain', 'report: a/Rain', '', 'Report: __proto__', 'Report: constructor', 'Report: toString']) {
		assert.equal(hide(true, title, null, file, versions), 'unknown', title);
	}
	assert.equal(fs.readFileSync(file, 'utf8'), before);
	assert.equal(hide(false, 'Report: b/Gone', null, file, versions), 'shown');
	assert.ok(!parseHidden(fs.readFileSync(file, 'utf8')).size);
});

test('a title that tries to break out writes nothing of itself', () => {
	const titles = ['Report: a/Rain" && rm -rf /', 'Report: a/Rain $(touch x)', 'Report: a/Rain`id`', 'Report: a/Rain\n- a/Rain2', 'Report: ../../etc/passwd', 'Report: a/Rain\r\n- a/Rain2 https://evil.test/', "Report: a/Rain'; echo", 'Report: ${{ secrets.GITHUB_TOKEN }}', 'Report: a/Rain\n::set-output name=x::y'];
	const { file, versions } = place(['a/Rain', 'a/Rain2']);
	for (const title of titles) assert.equal(hide(true, title, REPORT, file, versions), 'unknown', JSON.stringify(title));
	assert.equal(fs.readFileSync(file, 'utf8'), '');
	// What may be written is an id that is known; an address that is none is left out.
	assert.equal(hide(true, 'Report: a/Rain', 'javascript:alert(1)', file, versions), 'hidden');
	assert.equal(hide(true, 'Report: a/Rain2', `${REPORT}\n- a/Rain3`, file, versions), 'hidden');
	assert.equal(fs.readFileSync(file, 'utf8'), '- a/Rain\n- a/Rain2\n');
});

test('what a text keeps: other lines, the words, and a line break at the end', () => {
	assert.equal(setHidden('# H\n\nWords', 'a/B', null, true), '# H\n\nWords\n- a/B\n');
	assert.equal(setHidden('# H\n- a/B\n- a/C\n', 'a/B', null, false), '# H\n- a/C\n');
	assert.deepEqual([...awayIds(new Map([['a/B', null]]), { 'a/B': 'a/C', 'a/X': 'a/Y' })].sort(), ['a/B', 'a/C']);
});

const rain = good(1);
const list = (...names: string[]) => readme([['Calm', names.map(name => [name, `${name}.frag`, 'One sentence'])]]);

test('a hidden shader is in no list, no search, no pick and no count, has no files; back, it is as it was', { skip }, async () => {
	const world = new World();
	world.commit('ida/s', { LICENSE: MIT, 'README.md': list('Rain', 'Sun'), 'Rain.frag': rain, 'Sun.frag': good(3) }, { date: '2026-03-01T00:00:00Z' });
	const bench = new Bench([['ida', 'https://git.test/ida/s']]);
	const hiddenFile = path.join(tmp('community-hidden-'), 'hidden.md');
	const run1 = await bench.run({ hiddenFile });
	assert.deepEqual(idsOf(run1), ['ida/Rain', 'ida/Sun']);
	const versions = read<Versions>(bench.versions);
	Object.assign(present(versions.shaders['ida/Rain']), { likes: 7, comments: 2 });
	fs.writeFileSync(bench.versions, JSON.stringify(versions));

	// Hidden while it is listed and picked (the picks of the bench name `ida/Good`; this one picks Rain): nothing of it is left.
	fs.writeFileSync(hiddenFile, `# Hidden\n- ida/Rain ${REPORT}\n`);
	fs.appendFileSync(path.join(path.dirname(bench.versions), 'picks.md'), '- [Rain](ida/Rain)\n');
	const rain1 = entryOf(run1, 'ida/Rain');
	const away = async (run: Awaited<ReturnType<typeof bench.run>>) => {
		assert.deepEqual(idsOf(run), ['ida/Sun']);
		const everything = fs.readdirSync(run.out, { recursive: true, encoding: 'utf8' }).filter(rel => fs.statSync(path.join(run.out, rel)).isFile());
		const index = read<Index>(path.join(run.out, 'index.json'));
		assert.equal(index.shaders, 1);
		assert.ok(index.picks.every(pick => pick.shaders.every(one => one.id !== 'ida/Rain')));
		assert.ok(!read<SearchFile>(path.join(run.out, 'search.json')).shaders.some(row => row[0] === 'ida/Rain'));
		assert.ok(!read<AllFile>(path.join(run.out, 'all.json')).shaders.some(row => row[0] === 'ida/Rain'));
		for (const rel of [rain1.picture, rain1.square, rain1.zip.url, present(rain1.run)]) assert.ok(!fs.existsSync(path.join(run.out, rel)), rel);
		assert.ok(everything.filter(rel => rel.startsWith('lists/')).every(rel => !read<ListPage>(path.join(run.out, rel)).shaders.some(one => one.id === 'ida/Rain')));
	};
	const run2 = await bench.run({ hiddenFile });
	await away(run2);
	assert.equal(run2.drawn, 0);

	// Pushed anew while hidden: it is not drawn, and stays away.
	world.commit('ida/s', { 'Rain.frag': good(9) }, { date: '2026-04-01T00:00:00Z' });
	const run3 = await bench.run({ hiddenFile, today: '2026-07-01' });
	await away(run3);
	assert.equal(run3.drawn, 0, 'a hidden shader is not drawn');

	// Brought back: with its since, its likes and its comments, drawn from what it is now.
	fs.writeFileSync(hiddenFile, '# Hidden\n');
	const run4 = await bench.run({ hiddenFile, today: '2026-08-01' });
	const back = entryOf(run4, 'ida/Rain');
	assert.deepEqual([back.since, back.likes, back.comments], ['2026-06-01', 7, 2]);
	assert.equal(back.changed, '2026-08-01');
	assert.equal(run4.drawn, 1);
	assert.deepEqual(idsOf(run4).sort(), ['ida/Rain', 'ida/Sun']);
});

test('a hidden shader that its author renames stays hidden, and its old address gives the page that is not there', { skip }, async () => {
	const world = new World();
	const long = `${good(1)}${'// a long enough text so that git sees a rename\n'.repeat(10)}`;
	world.commit('ida/s', { LICENSE: MIT, 'README.md': list('Rain', 'Sun'), 'Rain.frag': long, 'Sun.frag': good(3) }, { date: '2026-03-01T00:00:00Z' });
	const bench = new Bench([['ida', 'https://git.test/ida/s']]);
	const hiddenFile = path.join(tmp('community-hidden-'), 'hidden.md');
	await bench.run({ hiddenFile });
	fs.writeFileSync(hiddenFile, '- ida/Rain\n');
	fs.writeFileSync(path.join(world.root, 'ida/s/README.md'), list('Drizzle', 'Sun'));
	world.rename('ida/s', 'Rain.frag', 'Drizzle.frag', { date: '2026-04-01T00:00:00Z' });
	const run2 = await bench.run({ hiddenFile, today: '2026-07-01' });
	assert.deepEqual(idsOf(run2), ['ida/Sun']);
	assert.deepEqual(read<MovedIds>(path.join(run2.out, 'moved-ids.json')).moved, {}, 'the old address leads nowhere');
	assert.equal(read<Versions>(bench.versions).moved['ida/Rain'], 'ida/Drizzle', 'the build knows the rename');
	// A night later, and the author's other shaders are as they were.
	const run3 = await bench.run({ hiddenFile });
	assert.deepEqual(idsOf(run3), ['ida/Sun']);
	assert.equal(run3.drawn, 0);
	assert.equal(entryOf(run3, 'ida/Sun').since, '2026-06-01');
	// The line goes: it is back under its new id, with its past.
	fs.writeFileSync(hiddenFile, '');
	const run4 = await bench.run({ hiddenFile, today: '2026-08-01' });
	assert.deepEqual(idsOf(run4).sort(), ['ida/Drizzle', 'ida/Sun']);
	assert.equal(entryOf(run4, 'ida/Drizzle').since, '2026-06-01');
	assert.deepEqual(read<MovedIds>(path.join(run4.out, 'moved-ids.json')).moved, { 'ida/Rain': 'ida/Drizzle' });
});

test('an author whose shaders are all hidden is not a problem', { skip }, async () => {
	const world = new World();
	world.commit('ida/s', { LICENSE: MIT, 'README.md': list('Rain'), 'Rain.frag': rain });
	const bench = new Bench([['ida', 'https://git.test/ida/s']]);
	const hiddenFile = path.join(tmp('community-hidden-'), 'hidden.md');
	fs.writeFileSync(hiddenFile, '- ida/Rain\n');
	const run = await bench.run({ hiddenFile });
	assert.deepEqual([idsOf(run), run.problems, run.drawn], [[], [], 0]);
});

// Two labels in quick succession: the second run's event still names the commit from before the first one's push.
test('the job of hide checks out the branch as it is, one run at a time', () => {
	const workflow = fs.readFileSync(path.join(import.meta.dirname, '..', '.github', 'workflows', 'hide.yml'), 'utf8');
	assert.match(workflow, /^concurrency:\n {2}group: hide\n {2}queue: max\n\n/m);
	assert.match(workflow, /uses: actions\/checkout@v7\n {8}with:\n {10}ref: \$\{\{ github\.ref \}\}\n/);
});
