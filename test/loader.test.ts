// What the site does with what the app's loader says, and what it lets the loader read. The rules of the format are
// the app's, and tested there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { prepare } from '../build/candidates.ts';
import { groupsOf, usedUniforms } from '../build/groups.ts';
import { Loader } from '../build/loader.ts';
import { loadShader, type LoadedShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { png, tmp } from './helpers.ts';

type Folder = Record<string, string | Buffer | { link: string }>;

const MAIN = 'void main() {}\n';

const loader = new Loader();
after(() => loader.close());

function folderOf(files: Folder): Sandbox {
	const dir = tmp('community-loader-');
	for (const [rel, content] of Object.entries(files)) {
		const file = path.join(dir, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		if (typeof content === 'object' && 'link' in content) fs.symlinkSync(content.link, file);
		else fs.writeFileSync(file, content);
	}
	return new Sandbox(dir);
}

const load = (files: Folder, entry = 'a.frag') => loadShader(loader, folderOf(files), entry);

async function loaded(files: Folder, entry?: string): Promise<LoadedShader> {
	const shader = await load(files, entry);
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	return shader;
}

/** Its errors, as "file:line message". */
async function errorsOf(files: Folder, entry?: string): Promise<string[]> {
	const { errors = [] } = await load(files, entry);
	return errors.map(({ file, line, message }) => `${file}:${line} ${message}`);
}

const withInput = (ref: string, type = 'sampler2D'): string => `#pragma se input "${ref}"\nuniform ${type} picture;\n${MAIN}`;

/** The header of a PNG of this size, and nothing behind it. */
function pngOf(width: number, height: number): Buffer {
	const bytes = png().subarray(0, 33);
	bytes.writeUInt32BE(width, 16);
	bytes.writeUInt32BE(height, 20);
	return bytes;
}

test('a path the app does not take is refused in its words, at its place', async () => {
	const sentences: [string, RegExp][] = [
		['../../x.glsl', /^Ink\/main\.frag:1 Path leaves the project folder/],
		['/etc/passwd', /Path is absolute/],
		['C:/x', /drive letter/],
		['https://x/y', /Path is a URI/],
		['a\\b', /backslash/],
		['.git/config', /version-control/],
	];
	for (const [ref, sentence] of sentences) assert.match((await errorsOf({ 'Ink/main.frag': `#include "${ref}"\n${MAIN}` }, 'Ink/main.frag')).join('\n'), sentence);
});

test('what goes into the ZIP: all that the shader is made of, by the names in the folder, and the manifest that names it', async () => {
	const decomposed = 'größe.glsl'.normalize('NFD');
	const { files, job } = await loaded({
		'Ink/main.frag': `#include "../lib/${'größe.glsl'.normalize('NFC')}"\n${withInput('p.png')}`,
		[`lib/${decomposed}`]: '// ä\n',
		'Ink/p.png': png(),
		'Ink/other.glsl': '',
		'shader-project.json': '{"entry": "Ink/main.frag"}',
	}, 'Ink/main.frag');
	assert.deepEqual([...files.keys()].sort(), ['Ink/main.frag', 'Ink/p.png', `lib/${decomposed}`, 'shader-project.json'].sort());
	assert.deepEqual(job.pictures, [{ path: 'Ink/p.png', mime: 'image/png', b64: png().toString('base64') }]);
});

test('a ZIP of one file takes the manifest that makes it its folder\'s main shader, and no other', async () => {
	const names = async (entry: string): Promise<string[]> => [...(await loaded({ 'Ink/wide.frag': MAIN, 'Ink/shader-project.json': `{"entry": "${entry}"}` }, 'Ink/wide.frag')).files.keys()].sort();
	assert.deepEqual(await names('wide.frag'), ['Ink/shader-project.json', 'Ink/wide.frag']);
	assert.deepEqual(await names('other.frag'), ['Ink/wide.frag']);
});

test('a library goes into the ZIP whole, with its licence and a manifest that names the file that runs', async () => {
	const library: Folder = {
		'Ink/shader-project.json': '{"entry": "gone.frag", "libraries": {"noise": "anna/noise@3", "own": "../own"}}',
		'Ink/lib/noise/noise.glsl': '#include "hash.glsl"\n',
		'Ink/lib/noise/hash.glsl': 'float hash;\n',
		'Ink/lib/noise/more/unread.glsl': '',
		'Ink/lib/noise/LICENSE': 'MIT',
		'Ink/lib/noise/.hidden': '',
		'Ink/lib/other/other.glsl': '',
	};
	const { files, code } = await loaded({ ...library, 'Ink/ink.frag': `#include <noise/noise.glsl>\n${MAIN}` }, 'Ink/ink.frag');
	assert.match(code, /float hash;/);
	assert.deepEqual([...files.keys()].sort(), ['Ink/ink.frag', 'Ink/lib/noise/LICENSE', 'Ink/lib/noise/hash.glsl', 'Ink/lib/noise/more/unread.glsl', 'Ink/lib/noise/noise.glsl', 'Ink/shader-project.json']);
	const manifest = JSON.parse(String(files.get('Ink/shader-project.json'))) as object;
	assert.deepEqual(manifest, { entry: 'ink.frag', libraries: { noise: 'anna/noise@3' } });
	assert.match((await errorsOf({ ...library, 'Ink/ink.frag': `#include <none/x.glsl>\n${MAIN}` }, 'Ink/ink.frag')).join(), /^Ink\/ink\.frag:1 File not found: Ink\/lib\/none\/x\.glsl/);
	assert.match((await errorsOf({ ...library, 'Ink/lib/noise/link': { link: '/etc/passwd' }, 'Ink/ink.frag': `#include <noise/noise.glsl>\n${MAIN}` }, 'Ink/ink.frag')).join(), /Ink\/lib\/noise cannot go along with the shader/);
});

test('nothing is read behind a link, and no more than a shader may hold', async () => {
	const outside = tmp('community-outside-');
	fs.writeFileSync(path.join(outside, 'x.glsl'), 'secret');
	for (const ref of ['x.glsl', 'none.glsl']) {
		assert.deepEqual(await errorsOf({ 'a.frag': `#include "lib/${ref}"\n${MAIN}`, lib: { link: outside } }), [
			`a.frag:1 Could not read lib/${ref}: lib/${ref} is, or lies below, a symbolic link; links are not followed`,
		]);
	}
	const large = '//\n'.repeat(1 << 18);
	const includes = [0, 1, 2, 3, 4, 5].map(index => `p${index}.frag`);
	const files: Folder = Object.fromEntries(includes.map(name => [name, `${MAIN}/*${large}*/`]));
	files['a.frag'] = includes.map((name, index) => `#pragma se input "${name}"\nuniform sampler2D s${index};\n`).join('') + MAIN;
	assert.deepEqual(await errorsOf(files), ['a.frag:0 the files of the shader together are larger than 4 MiB']);
});

test('a picture is refused before it is decoded, where it is first read', async () => {
	assert.deepEqual(await errorsOf({ 'a.frag': withInput('p.png'), 'p.png': pngOf(5000, 5000) }), ['a.frag:1 p.png has 25000000 pixels, more than the limit of 16777216']);
	assert.deepEqual(await errorsOf({ 'a.frag': withInput('p.png'), 'p.png': pngOf(5, 5).subarray(0, 12) }), ['a.frag:1 Cannot decode p.png, it is not a PNG, JPEG or OpenEXR image']);
	assert.match((await errorsOf({ 'a.frag': withInput('p.png', 'samplerCube'), 'p.png': pngOf(5, 5) })).join(), /^a\.frag:1 p\.png is 5x5, but a samplerCube reads a strip/);
	assert.deepEqual(await errorsOf({ 'a.frag': withInput('p.png', 'samplerCube'), 'p.png': pngOf(30, 5) }), []);
});

test('the plan: the app\'s record with its own names, what is included in its place, and where each line is from', async () => {
	const { job } = await loaded({
		'a.frag': '#version 300 es\n#include "b.glsl"\nvoid main() {}\n',
		'b.glsl': '#include "c.glsl"\nfloat b;\n',
		'c.glsl': 'float c;',
	});
	const [program] = job.plan.programs as { file: string; lines: string[]; sourceMap: { file: string; line: number; count: number }[] }[];
	assert.equal(program?.file, 'a.frag');
	const { lines = [], sourceMap = [] } = program ?? {};
	const places = sourceMap.flatMap(({ file, line, count }) => Array.from({ length: count }, (_, i) => `${file}:${line + i}`));
	assert.equal(places.length, lines.length);
	const placeOf = (line: string): string | undefined => places[lines.indexOf(line)];
	assert.deepEqual(['#version 300 es', 'float c;', 'float b;', 'void main() {}'].map(placeOf), ['a.frag:1', 'c.glsl:1', 'b.glsl:2', 'a.frag:3']);
});

test('groups come from the code: declared and used, comments left out', async () => {
	const { code } = await loaded({
		'a.frag': `#include "lib.glsl"
uniform vec2 touch; uniform vec3 gravity; uniform float micAmplitude; uniform float time;
// uniform vec4 date;
uniform float battery; /* daytime is not used */ uniform vec3 daytime;
void main() { vec2 t = touch; float b = battery; }
`,
		'lib.glsl': 'float f() { return micAmplitude; }\n',
	});
	const uses = usedUniforms(code);
	assert.deepEqual(groupsOf(uses, 2), ['touch', 'sound', 'phone', 'multipass']);
	assert.ok(!uses.has('gravity'));
	assert.ok(!uses.has('daytime'));
});

test('a shader whose ZIP the app would refuse for its number of files is refused', async () => {
	const prepared = async (more: number) => {
		const folder = folderOf({
			LICENSE: 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\n',
			'a.frag': `#include <noise/noise.glsl>\n${MAIN}`,
			'shader-project.json': '{"entry":"a.frag","libraries":{"noise":"anna/noise@1"}}',
			'lib/noise/noise.glsl': 'float n;\n',
			...Object.fromEntries(Array.from({ length: more }, (_, i) => [`lib/noise/${i}.txt`, `${i}`])),
		});
		const candidate = { id: 'anna/a', entry: 'a.frag', path: 'a', text: 'a', line: null, heading: null, rel: 'a.frag', refused: null };
		return prepare(candidate, { repository: folder, folder, fromTop: rel => rel }, new Map(), loader);
	};
	// With the shader, the manifest, the library's file and the licence these are 640.
	const most = await prepared(636);
	assert.ok(!('refused' in most), JSON.stringify(most));
	assert.equal(most.files.size, 640);
	assert.deepEqual(await prepared(637), { refused: 'its ZIP would hold 641 files, and the app opens none with more than 640' });
});

test('the microphone as samples, and what only a vertex shader reads, count too', async () => {
	const { code, words, files } = await loaded({
		'a.frag': `#version 300 es\nuniform highp sampler2D microphoneSamples;\n#pragma se sound "tone.frag"\n${MAIN}`,
		'a.vert': `#version 300 es\n#pragma se draw points vertices=10 blend=add\nuniform vec2 touch;\nvoid main() { gl_Position = vec4(touch, 0.0, 1.0); }\n`,
		'tone.frag': MAIN,
	});
	assert.deepEqual(words, ['microphoneSamples']);
	assert.ok(usedUniforms(code).has('touch'));
	assert.deepEqual([...files.keys()].sort(), ['a.frag', 'a.vert', 'tone.frag']);
	assert.deepEqual(groupsOf(new Set(['input microphoneSamples']), 1), ['sound']);
});

test('a shader the process ends at is refused, and the next one is read', async () => {
	const good = folderOf({ 'a.frag': MAIN });
	let asked = 0;
	const refused = await loader.read('a.frag', {
		read() {
			asked++;
			loader.close();
			return null;
		},
		list: () => null,
	});
	assert.equal(asked, 2, 'it is tried once more');
	assert.ok(refused.errors && refused.hung);
	assert.equal((await loadShader(loader, good, 'a.frag')).errors, undefined);
});

test('of a million errors the first are told, and how many there are', async () => {
	const { errors, count } = await loader.read('a.frag', { read: rel => rel === 'a.frag' ? Buffer.from(`${'#pragma se x\n'.repeat(50_000)}${MAIN}`) : null, list: () => null }) as { errors: object[]; count: number };
	assert.deepEqual([errors.length, count], [20, 50_000]);
});

test('a directive that cannot be gets its sentence, whatever its words are', async () => {
	// Names that every JavaScript object has.
	const errors = (directive: string) => errorsOf({ 'a.frag': `#pragma se ${directive}\nuniform sampler2D toString;\n${MAIN}` });
	assert.deepEqual(await errors('input filter=linear toString=1'), ['a.frag:1 Unknown key \'toString\' for #pragma se input, use one of frame, filter, min, mag, mipmap, wrap, output, as']);
	assert.deepEqual(await errors('input filter=linear'), ['a.frag:1 Say what toString reads: a file, #pragma se input "assets/toString.png", or this pass, #pragma se input self frame=previous']);
	assert.deepEqual(await errors('constructor filter=linear'), ['a.frag:1 Unknown command se constructor, only #pragma se input, pass, output, loop, control, draw and sound exist']);
	// One mistake, one sentence: the path without quotes is not looked for.
	assert.deepEqual(await errors('output initial=seed.png'), ['a.frag:1 Invalid path seed.png, write it in double quotes such as "assets/noise.png"']);
});
