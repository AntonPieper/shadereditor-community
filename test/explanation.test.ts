// What of a shader's explanation travels in its ZIP. The build test needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { addExplanation } from '../build/explanation.ts';
import { Sandbox } from '../build/sandbox.ts';
import { Bench, entryOf, good, MIT, png, readme, skip, tmp, World, type Files } from './helpers.ts';

/** A folder with these files, as the build finds it. */
function folderOf(files: Files): Sandbox {
	const root = tmp('community-explanation-');
	for (const [rel, content] of Object.entries(files)) {
		const file = path.join(root, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		if (content === null) continue;
		if (typeof content === 'object' && 'link' in content) fs.symlinkSync(content.link, file);
		else fs.writeFileSync(file, content);
	}
	return new Sandbox(root);
}

/** What is taken for the shader `rel`, beside what it already holds, and what is said. */
function explain(files: Files, { rel = 'S/main.frag', held = ['S/main.frag'], room = { files: 256, bytes: 4 << 20 } } = {}): { taken: string[]; left: string[] } {
	const folder = folderOf({ 'S/main.frag': 'x', ...files });
	const zip = new Map(held.map(name => [name, folder.bytes(name)]));
	const left = addExplanation(folder, rel, zip, room);
	return { taken: [...zip.keys()].filter(name => !held.includes(name)).sort(), left };
}

test('the README in every language, and the pictures they show, go along', () => {
	const { taken, left } = explain({
		'S/README.md': '![a](pictures/a.png)\n![b](<pictures/two words.png> "title")\n[![c](./c%20d.png)](https://example.org)\ntext ![d](pictures/../d.png) and ![up](../S/up.png)\n',
		'S/readme.de.md': '![a](pictures/a.png) ![e](e.png?raw=1#x)\n',
		'S/notes.md': '![x](x.png)',
		'S/pictures/a.png': 'a', 'S/pictures/two words.png': 'b', 'S/c d.png': 'c', 'S/d.png': 'd', 'S/up.png': 'u', 'S/e.png': 'e', 'S/x.png': 'x', 'S/not shown.png': 'n',
	});
	assert.deepEqual(taken, ['S/README.md', 'S/c d.png', 'S/d.png', 'S/e.png', 'S/pictures/a.png', 'S/pictures/two words.png', 'S/readme.de.md', 'S/up.png']);
	assert.deepEqual(left, []);
});

test('what a page only writes as code is no picture', () => {
	const { taken, left } = explain({ 'S/README.md': '```\n![a](a.png)\n```\n`![b](b.png)` and `` ` ![c](c.png) ``\n~~~\n![d](d.png)\n', 'S/a.png': 'a', 'S/b.png': 'b', 'S/c.png': 'c', 'S/d.png': 'd' });
	assert.deepEqual(taken, ['S/README.md']);
	assert.deepEqual(left, []);
});

test('a picture outside the folder, a link, one that is missing and a name no ZIP holds are left out and said', () => {
	const { taken, left } = explain({
		'S/README.md': '![a](../outside.png) ![b](/S/a.png) ![c](https://example.org/c.png) ![d](gone.png) ![e](link.png) ![f](.hidden.png) ![g](A.png) ![h](..) ![i](link/a.png) ![j](%2e%2e/outside.png)',
		'outside.png': 'o', 'S/a.png': 'a', 'S/link.png': { link: '../outside.png' }, 'S/.hidden.png': 'h', 'S/link': { link: '..' },
	});
	assert.deepEqual(taken, ['S/README.md']);
	assert.equal(left.length, 10, left.join('\n'));
	const why = (target: string): string => left.find(sentence => sentence.includes(target)) ?? '';
	for (const target of ['../outside.png', '/S/a.png', 'https://', '%2e%2e']) assert.match(why(target), /does not lie in the shader's folder/);
	for (const target of ['gone.png', 'S/A.png']) assert.match(why(target), /no such file/);
	for (const target of ['link.png', 'link/a.png']) assert.match(why(target), /links are not followed/);
	assert.match(why('.hidden.png'), /starts with a dot|dot/);
});

test('a linked README is left out and said', () => {
	const { taken, left } = explain({ 'S/README.md': { link: '../other.md' }, 'other.md': 'x' });
	assert.deepEqual(taken, []);
	assert.match(left.join(), /links are not followed/);
});

test('what would pass the limits of a ZIP is left out, and what is smaller still goes', () => {
	const files = { 'S/README.md': '![big](big.png) ![small](small.png)', 'S/big.png': 'x'.repeat(100), 'S/small.png': 's' };
	const bytes = explain(files, { room: { files: 256, bytes: 60 } });
	assert.deepEqual(bytes.taken, ['S/README.md', 'S/small.png']);
	assert.match(bytes.left.join(), /big\.png is left out: the files of the shader together would be larger/);
	const count = explain(files, { room: { files: 2, bytes: 4 << 20 } });
	assert.deepEqual(count.taken, ['S/README.md']);
	assert.equal(count.left.length, 2);
});

test('a shader that is a single file takes no README', () => {
	const files = { 'README.md': '![a](a.png)', 'a.png': 'a', 'Ink.frag': 'x', 'Cat/README.md': 'a list', 'Cat/Ink.frag': 'x' };
	for (const rel of ['Ink.frag', 'Cat/Ink.frag', 'main.frag']) {
		assert.deepEqual(explain({ ...files, [rel]: 'x' }, { rel, held: [rel] }), { taken: [], left: [] }, rel);
	}
});

test('the ZIP of a shader holds its explanation; only the README changed offers the update', { skip }, async () => {
	const world = new World();
	world.commit('nina/shaders', {
		LICENSE: MIT,
		'README.md': readme([['x', [['Own', 'Own/'], ['Plain', 'Plain.frag']]]]),
		'Own/main.frag': good(1),
		'Own/README.md': '![p](p.png)\n![q](../outside.png)\n',
		'Own/p.png': png(),
		'Plain.frag': good(2),
	});
	const bench = new Bench([['nina', 'https://git.test/nina/shaders']]);
	const first = await bench.run({ timeout: 25000 });
	const names = (zip: Buffer): boolean[] => ['Own/README.md', 'Own/p.png'].map(name => zip.includes(name));
	const zip = (run: typeof first, id: string): Buffer => fs.readFileSync(path.join(run.out, entryOf(run, id).zip.url));
	assert.deepEqual(names(zip(first, 'nina/Own')), [true, true]);
	assert.ok(!zip(first, 'nina/Plain').includes('README.md'));
	assert.match(first.leftOut.map(({ why }) => why).join(), /nina\/Own: the picture \.\.\/outside\.png of Own\/README\.md is left out/);
	world.commit('nina/shaders', { 'Own/README.md': '![p](p.png)\nNow with words.\n' });
	const second = await bench.run({ timeout: 25000, today: '2026-06-02' });
	assert.notEqual(entryOf(second, 'nina/Own').zip.sha256, entryOf(first, 'nina/Own').zip.sha256);
	assert.equal(entryOf(second, 'nina/Own').changed, '2026-06-02');
	assert.equal(entryOf(second, 'nina/Plain').changed, '2026-06-01');
});
