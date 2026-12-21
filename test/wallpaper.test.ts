// The rule for a wallpaper (what truly cannot be one: a camera, a microphone, nothing shown until a
// touch) and the notices of others that travel in a ZIP beside the LICENSE. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Bench, entryOf, good, MIT, readme, skip, World, type Files } from './helpers.ts';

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

/** Six passes in a line, each drawing the one before it, and a finger that changes a lot. */
const SIX: Files = { 'Busy/main.frag': busyPass('p1', true) };
for (let i = 1; i <= 5; i++) SIX[`Busy/p${i}.frag`] = busyPass(i < 5 ? `p${i + 1}` : null, false);
function busyPass(next: string | null, touched: boolean): string {
	const input = next ? `#pragma se input "${next}.frag"\nuniform sampler2D ${next};\n` : '';
	const below = next ? `texture2D(${next}, uv)` : 'vec4(uv, 0.5 + 0.5 * sin(time), 1.0)';
	const finger = touched ? 'mix(c, vec4(1.0, 0.0, 0.0, 1.0), step(distance(gl_FragCoord.xy, touch), 120.0))' : 'c';
	return `precision mediump float;\n${input}uniform vec2 resolution; uniform vec2 touch; uniform float time;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; vec4 c = ${below}; gl_FragColor = ${finger}; }\n`;
}

const WALLPAPERS: Files = {
	LICENSE: MIT,
	'README.md': readme([['Wallpapers', [['Camera', 'Camera.frag'], ['Sound', 'Sound.frag'], ['Flat', 'Flat.frag'], ['Busy', 'Busy/']]]]),
	'Camera.frag': '#extension GL_OES_EGL_image_external : require\nprecision mediump float;\nuniform samplerExternalOES cameraBack; uniform vec2 resolution;\nvoid main() { gl_FragColor = texture2D(cameraBack, gl_FragCoord.xy / resolution); }\n',
	'Sound.frag': 'precision mediump float;\nuniform float micAmplitude; uniform vec2 resolution;\nvoid main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, micAmplitude, 1.0); }\n',
	'Flat.frag': 'precision mediump float;\nuniform vec2 resolution; uniform vec2 touch;\nvoid main() { vec2 uv = gl_FragCoord.xy / resolution; gl_FragColor = touch.x > 0.0 ? vec4(uv, 0.5, 1.0) : vec4(0.5, 0.5, 0.5, 1.0); }\n',
	...SIX,
};

test('a wallpaper is turned down for a camera, a microphone, or nothing shown until a touch; not for a finger or for passes', { skip }, async () => {
	const world = new World();
	world.commit('wally/shaders', WALLPAPERS);
	const run = await new Bench([['wally', 'https://git.test/wally/shaders']]).run({ timeout: 25000 });
	const subject = (name: string): string | null | undefined => run.entries.find(({ id }) => id === `wally/${name}`)?.subject;
	for (const name of ['Camera', 'Sound', 'Flat']) {
		assert.equal(subject(name), null, `${name} cannot be a wallpaper`);
		assert.ok(!entryOf(run, `wally/${name}`).groups.includes('wallpaper'), name);
		assert.match(run.notes.find(({ why }) => why.startsWith(`wally/${name}`))?.why ?? '', /cannot be a wallpaper \(it listens, looks through the camera, or shows nothing until it is touched\)/);
	}
	const busy = entryOf(run, 'wally/Busy');
	assert.equal(busy.passes, 6);
	assert.equal(busy.subject, 'wallpapers', 'a finger that changes much, and six passes, are no fault');
	assert.ok(busy.groups.includes('wallpaper'));
	assert.ok(busy.groups.includes('touch') && busy.groups.includes('multipass'));
	assert.equal(run.notes.find(({ why }) => why.startsWith('wally/Busy')), undefined);
});

test('the notices of others beside the LICENSE of a shader travel in its ZIP', { skip }, async () => {
	const world = new World();
	const files: Files = {
		LICENSE: MIT,
		'THIRD-PARTY.md': 'Noise by somebody else, MIT, Copyright (c) 2020 Somebody Else\n',
		'README.md': readme([['x', [['Top', 'Top.frag'], ['Own', 'Own/']]]]),
		'Top.frag': good(1),
		'Own/main.frag': good(2),
		'Own/LICENSE': MIT,
		'Own/Notice.TXT': 'Copyright of the one beside Own/LICENSE\n',
	};
	world.commit('nina/shaders', files);
	world.commit('otto/shaders', { LICENSE: MIT, 'README.md': readme([['x', [['Plain', 'Plain.frag']]]]), 'Plain.frag': good(3) });
	const bench = new Bench([['nina', 'https://git.test/nina/shaders'], ['otto', 'https://git.test/otto/shaders']]);
	const run = await bench.run({ timeout: 25000 });
	const zip = (id: string): Buffer => fs.readFileSync(path.join(run.out, entryOf(run, id).zip.url));
	assert.deepEqual(zipNames(zip('nina/Top')), ['LICENSE', 'THIRD-PARTY.md', 'Top.frag'], 'beside the LICENSE');
	assert.deepEqual(zipNames(zip('nina/Own')), ['LICENSE', 'Notice.TXT', 'Own/main.frag'], 'beside its own LICENSE: that notice, in another case, and not the one at the top');
	assert.deepEqual(zipNames(zip('otto/Plain')), ['LICENSE', 'Plain.frag'], 'no notice, none added');
});
