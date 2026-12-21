// An author who keeps shaders in folders: the top README links folders, each folder's README lists its shaders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { candidatesOf } from '../build/candidates.ts';
import type { Versions } from '../build/versions.ts';
import { Sandbox } from '../build/sandbox.ts';
import { subjectOf } from '../build/subjects.ts';
import { Bench, entryOf, good, idsOf, MIT, read, skip, tmp, whyRefused, World, type Files } from './helpers.ts';

/** The candidates of an author's folder made of `files`: [id, heading, rel]. */
function listed(files: Files): [string, string | null, string][] {
	const dir = tmp('community-sub-');
	for (const [rel, content] of Object.entries(files)) {
		const file = path.join(dir, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		if (content !== null && typeof content === 'object' && 'link' in content) fs.symlinkSync(content.link, file);
		else if (content !== null) fs.writeFileSync(file, content);
	}
	const folder = new Sandbox(dir);
	const text = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
	return candidatesOf('a', folder, text).map(({ id, heading, rel }) => [id, heading, rel]);
}

const SHADER = 'void main() {}\n';

test('the old shape: headings in the top README, shaders at the top', () => {
	assert.deepEqual(listed({ 'README.md': '## Wallpapers\n- [Ink](Ink/)\n- [Swirl](Swirl.frag)\n', 'Ink/main.frag': SHADER, 'Swirl.frag': SHADER }), [
		['a/Ink', 'Wallpapers', 'Ink/main.frag'],
		['a/Swirl', 'Wallpapers', 'Swirl.frag'],
	]);
});

test('the new shape: a linked folder with a README of its own lists its shaders, under the name of the link', () => {
	const found = listed({
		'README.md': '- [Wallpapers](Wallpapers/)\n- [Touch & tilt](Touch%20&%20tilt/)\n- [3D](3D)\n- [lib](lib/)\n- [textures](textures/)\n',
		'Wallpapers/README.md': '## Ignored\n- [Ink](Ink/) Drifts\n- [Dusk](Dusk.frag)\n',
		'Wallpapers/Ink/main.frag': SHADER,
		'Wallpapers/Dusk.frag': SHADER,
		'Touch & tilt/README.md': '- [Pond](Pond/main.frag)\n',
		'Touch & tilt/Pond/main.frag': SHADER,
		'3D/readme.md': '- [Cube](Cube/)\n',
		'3D/Cube/main.frag': SHADER,
		'lib/noise.glsl': '',
		'textures/stars.png': '',
	});
	assert.deepEqual(found, [
		['a/Ink', 'Wallpapers', 'Wallpapers/Ink/main.frag'],
		['a/Dusk', 'Wallpapers', 'Wallpapers/Dusk.frag'],
		['a/Pond', 'Touch & tilt', 'Touch & tilt/Pond/main.frag'],
		['a/Cube', '3D', '3D/Cube/main.frag'],
	]);
	assert.deepEqual(found.map(([, heading]) => subjectOf(heading)), ['wallpapers', 'wallpapers', 'touch-and-tilt', '3d']);
});

test('mixed: shaders at the top and in a folder, in the order of the README', () => {
	assert.deepEqual(listed({
		'README.md': '## Calm\n- [Rain](Rain.frag)\n- [Patterns](Patterns/)\n- [Fog](Fog.frag)\n',
		'Rain.frag': SHADER, 'Fog.frag': SHADER,
		'Patterns/README.md': '- [Dots](Dots.frag)\n', 'Patterns/Dots.frag': SHADER,
	}).map(([id, heading]) => [id, heading]), [['a/Rain', 'Calm'], ['a/Dots', 'Patterns'], ['a/Fog', 'Calm']]);
});

test('a folder that is no shader and has no README is left out, a shader folder is a shader', () => {
	assert.deepEqual(listed({ 'README.md': '- [Empty](Empty/)\n- [Ink](Ink/)\n', 'Empty/x.txt': '', 'Ink/main.frag': SHADER, 'Ink/README.md': '- [Other](Other.frag)\n', 'Ink/Other.frag': SHADER }).map(([id]) => id), ['a/Ink']);
});

test('one level only: a folder in a folder is not read', () => {
	assert.deepEqual(listed({
		'README.md': '- [One](One/)\n',
		'One/README.md': '- [Two](Two/)\n- [Ink](Ink.frag)\n', 'One/Ink.frag': SHADER,
		'One/Two/README.md': '- [Three](Three/)\n', 'One/Two/Three/README.md': '- [Deep](Deep.frag)\n', 'One/Two/Three/Deep.frag': SHADER,
	}).map(([id]) => id), ['a/Ink']);
});

test('a folder\'s README that links upwards, out of the repository, or to itself lists nothing for those links', () => {
	assert.deepEqual(listed({
		'README.md': '- [One](One/)\n',
		'Top.frag': SHADER, 'x.frag': SHADER,
		'One/README.md': '- [Up](../Top.frag)\n- [Far](../../x.frag)\n- [Abs](/etc/x.frag)\n- [Web](https://example.com/Ink.frag)\n- [Self](./)\n- [Self again](../One/Ink.frag)\n- [Ink](Ink.frag)\n',
		'One/Ink.frag': SHADER,
	}).map(([id]) => id), ['a/Ink']);
});

test('a README of more than 64 KB is read as far as 64 KB', () => {
	const padding = `${'x'.repeat(70)}\n`.repeat(1000);
	assert.deepEqual(listed({
		'README.md': '- [One](One/)\n',
		'One/README.md': `- [Ink](Ink.frag)\n${padding}- [Late](Late.frag)\n`, 'One/Ink.frag': SHADER, 'One/Late.frag': SHADER,
	}).map(([id]) => id), ['a/Ink']);
});

test('a folder whose README is a symbolic link is refused with a sentence, and the others stay', () => {
	const found = listed({ 'README.md': '- [One](One/)\n- [Two](Two.frag)\n', 'Two.frag': SHADER, 'One/real.md': '- [Ink](Ink.frag)\n', 'One/README.md': { link: 'real.md' }, 'One/Ink.frag': SHADER });
	assert.deepEqual(found.map(([id]) => id), ['a/One', 'a/Two']);
});

test('a build: ids as before, a licence and includes from above, two of one name', { skip }, async () => {
	const world = new World();
	const files: Files = {
		LICENSE: MIT,
		'README.md': '# Mine\n- [Wallpapers](Wallpapers/)\n- [Patterns](Patterns/)\n- [lib](lib/)\n',
		'lib/inc.glsl': 'float f() { return 1.0; }\n',
		'Wallpapers/README.md': '- [Ink](Ink/) Drifts downhill\n- [Dusk](Dusk.frag) Slow colour\n',
		'Wallpapers/Ink/main.frag': `precision mediump float;\n#include "../../lib/inc.glsl"\nuniform vec2 resolution;\nvoid main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, f() * 0.5, 1.0); }\n`,
		'Wallpapers/Dusk.frag': good(2),
		'Patterns/README.md': '- [Ink again](Ink/) The same name\n',
		'Patterns/Ink/main.frag': good(3),
	};
	world.commit('zoe/s', files);
	const bench = new Bench([['zoe', 'https://git.test/zoe/s']]);
	const run = await bench.run({ timeout: 25000 });
	assert.deepEqual(idsOf(run).sort(), ['zoe/Dusk', 'zoe/Ink'], run.log.join('\n'));
	assert.match(whyRefused(run, 'zoe/Ink') ?? '', /same id as Wallpapers\/Ink; ids differ/);
	const ink = entryOf(run, 'zoe/Ink');
	assert.equal(ink.subject, 'wallpapers');
	assert.equal(ink.line, 'Drifts downhill');
	assert.equal(read<Versions>(bench.versions).shaders['zoe/Ink']?.file, 'Wallpapers/Ink/main.frag', 'the path is the one in the repository');
	assert.equal(ink.entry, 'Wallpapers/Ink/main.frag', 'the file that runs, as the ZIP has it');
	assert.equal(ink.licence, 'MIT', 'the licence is the one at the top of the repository');
});
