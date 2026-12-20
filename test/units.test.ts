// The parts of the build that need neither a repository nor a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { codeAddress, describeProblem, parseAuthors, resolveAddress, splitAddress } from '../build/authors.ts';
import { groupsOf, usedBuiltins } from '../build/groups.ts';
import { identify } from '../build/licence.ts';
import { newestFirst, popularFirst } from '../build/lists.ts';
import { nameProblem, resolveRef } from '../build/names.ts';
import { parsePicks, pickId } from '../build/picks.ts';
import { loadShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { textProblem, tidy } from '../build/text.ts';
import { formatVersions, type ShaderRecord, type Versions } from '../build/versions.ts';
import { makeZip, namesProblem } from '../build/zip.ts';
import { PHONE } from '../gallery/engine/phone.ts';
import { tmp } from './helpers.ts';

/** The sentence something is refused with; "" when it is not. */
const errorOf = (result: object): string => 'error' in result ? String(result.error) : '';

test('text from strangers: no HTML, no control or direction characters, limited', () => {
	assert.equal(textProblem('Rain', 'the name', 10), null);
	assert.match(textProblem('<b>Rain</b>', 'the name', 40) ?? '', /no HTML/);
	assert.match(textProblem('Ra\u0007in', 'the name', 40) ?? '', /control character/);
	assert.match(textProblem('evil\u202etxt.exe', 'the name', 40) ?? '', /direction/);
	assert.match(textProblem('a\u200bb', 'the name', 40) ?? '', /shows nothing/);
	assert.match(textProblem('x'.repeat(41), 'the name', 40) ?? '', /41 characters.*at most 40/);
	assert.match(textProblem('  ', 'the name', 40) ?? '', /empty/);
	assert.equal(textProblem('Ça va 🌧️ نمی\u200cدانم', 'the name', 40), null, 'ZWJ and ZWNJ stay: scripts and emoji need them');
	assert.equal(tidy('  a \t b\n c '), 'a b c');
});

test('authors.md: lines of "- [name](https address)", the rest is for people', () => {
	const { authors, problems: found } = parseAuthors(`# Authors
Some text with [a link](https://example.com).
- [anna](https://git.example/anna/shaders)
- [Anna](https://git.example/other)
- [bad name!](https://git.example/x)
- [bob](http://git.example/insecure)
- [carol](https://user:pw@git.example/x)
- [dave](https://localhost/x)
* [erin](https://git.example/erin/s/tree/main/shaders)
`);
	const problems = found.map(describeProblem);
	assert.deepEqual(authors.map(author => author.name), ['anna', 'erin']);
	assert.equal(problems.length, 5);
	assert.match(problems[0] ?? '', /authors\.md:4: the name "Anna" is taken/);
	assert.match(problems.join('\n'), /must be https/);
	assert.match(problems.join('\n'), /name or a password/);
});

test('an address as GitHub, GitLab and Forgejo show a folder, or any address git clones', () => {
	assert.deepEqual(splitAddress('https://github.com/o/r/tree/main/a/b'), { clone: 'https://github.com/o/r', marker: '/tree/', rest: 'main/a/b' });
	assert.deepEqual(splitAddress('https://gitlab.com/g/s/r/-/tree/dev/x/'), { clone: 'https://gitlab.com/g/s/r', marker: '/-/tree/', rest: 'dev/x' });
	assert.deepEqual(splitAddress('https://codeberg.org/o/r/src/branch/feat/x/y'), { clone: 'https://codeberg.org/o/r', marker: '/src/branch/', rest: 'feat/x/y' });
	assert.deepEqual(splitAddress('https://example.org/o/r.git'), { clone: 'https://example.org/o/r.git', marker: null, rest: null });
	assert.deepEqual(splitAddress('https://github.com/o/r/tree/main/My%20Shaders'), { clone: 'https://github.com/o/r', marker: '/tree/', rest: 'main/My Shaders' });
});

test('the address of the file that runs, at its commit, in the form of the author\'s host', () => {
	const sha = 'a'.repeat(40);
	assert.equal(codeAddress('https://github.com/o/r/tree/main/a', sha, 'a/Ink/main.frag'), `https://github.com/o/r/blob/${sha}/a/Ink/main.frag`);
	assert.equal(codeAddress('https://github.com/o/r', sha, 'My Shader.frag'), `https://github.com/o/r/blob/${sha}/My%20Shader.frag`, 'by the host when the address has no folder');
	assert.equal(codeAddress('https://gitlab.com/g/s/r/-/tree/dev/x', sha, 'x/A.frag'), `https://gitlab.com/g/s/r/-/blob/${sha}/x/A.frag`);
	assert.equal(codeAddress('https://codeberg.org/o/r.git', sha, 'A#1.frag'), `https://codeberg.org/o/r/src/commit/${sha}/A%231.frag`);
	assert.equal(codeAddress('https://example.org/o/r.git', sha, 'A.frag'), null, 'a host whose form is not known');
	assert.equal(codeAddress('https://example.org/o/r/-/tree/main', sha, 'A.frag'), `https://example.org/o/r/-/blob/${sha}/A.frag`, 'a marker names the form of any host');
	assert.equal(codeAddress('https://github.com/o/r/tree/', sha, 'A.frag'), null, 'an address that is refused');
});

test('a branch name may hold slashes: the repository says which branches it has', () => {
	const branches = () => ['main', 'integration', 'integration/project-mode'];
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/integration/project-mode/app/src', branches), { clone: 'https://h.example/o/r', branch: 'integration/project-mode', folder: 'app/src' });
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/integration/other', branches), { clone: 'https://h.example/o/r', branch: 'integration', folder: 'other' });
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/main', branches), { clone: 'https://h.example/o/r', branch: 'main', folder: '' });
	assert.deepEqual(resolveAddress('https://h.example/o/r', branches), { clone: 'https://h.example/o/r', branch: null, folder: '' });
	assert.match(errorOf(resolveAddress('https://h.example/o/r/tree/nope/x', branches)), /no branch/);
	assert.ok(errorOf(resolveAddress('https://h.example/o/r/tree/main/%2e%2e/x', branches)), 'a path that climbs out is no folder');
});

test('paths and names the app would refuse', () => {
	assert.deepEqual(resolveRef('lib/noise.glsl', 'Ink/main.frag'), { rel: 'Ink/lib/noise.glsl' });
	assert.deepEqual(resolveRef('../lib/noise.glsl', 'Ink/main.frag'), { rel: 'lib/noise.glsl' });
	assert.match(errorOf(resolveRef('../../x.glsl', 'Ink/main.frag')), /leaves the folder/);
	assert.match(errorOf(resolveRef('/etc/passwd', 'a.frag')), /absolute/);
	assert.match(errorOf(resolveRef('C:/x', 'a.frag')), /drive or an address/);
	assert.match(errorOf(resolveRef('https://x/y', 'a.frag')), /drive or an address/);
	assert.match(errorOf(resolveRef('a\\b', 'a.frag')), /backslash/);
	assert.match(errorOf(resolveRef('.git/config', 'a.frag')), /version-control|starts with a dot/);
	assert.match(errorOf(resolveRef('.hidden.glsl', 'a.frag')), /starts with a dot/);
	assert.match(errorOf(resolveRef('a|b.glsl', 'a.frag')), /character that no folder holds/);
	assert.match(nameProblem('x'.repeat(256)) ?? '', /longer than a name/);
	assert.equal(nameProblem('Back camera.frag'), null);
});

test('the ZIP: what the app imports, the same bytes for the same files', () => {
	const files = new Map([['Ink/main.frag', Buffer.from('void main(){}\n'.repeat(50))], ['LICENSE', Buffer.from('123456789')], ['lib/n.glsl', Buffer.alloc(0)]]);
	const zip = makeZip(files, '2026-12-20');
	const again = makeZip(new Map([...files].reverse()), '2026-12-20');
	assert.ok(zip.equals(again), 'sorted names, fixed time');
	// The end record: ends where the bytes end, lists all entries (LibraryImport.Tail.entries).
	const end = zip.length - 22;
	assert.equal(zip.readUInt32LE(end), 0x06054b50);
	assert.equal(zip.readUInt16LE(end + 10), 3);
	assert.equal(zip.readUInt16LE(end + 20), 0, 'no comment');
	const licence = zip.indexOf('LICENSE') - 30;
	assert.equal(zip.readUInt32LE(licence + 14), 0xcbf43926, 'the CRC-32 of "123456789"');
	assert.equal(namesProblem(['a/b.frag', 'LICENSE']), null);
	assert.match(namesProblem(['A.glsl', 'a.glsl']) ?? '', /differ only by case/);
	assert.match(namesProblem(['lib', 'lib/x.glsl']) ?? '', /file and a folder/);
	assert.match(namesProblem(['Lib/x.glsl', 'lib/y.glsl']) ?? '', /differ only by case/);
	assert.match(namesProblem(['a/.hidden']) ?? '', /starts with a dot/);
});

test('licences are told by their text, else "other"', () => {
	const mit = fs.readFileSync(path.join(import.meta.dirname, '..', 'LICENSE'), 'utf8');
	assert.equal(identify(mit), 'MIT');
	assert.equal(identify('Apache License\nVersion 2.0, January 2004'), 'Apache-2.0');
	assert.equal(identify('GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007'), 'GPL-3.0');
	assert.equal(identify('Attribution-NonCommercial-ShareAlike 3.0 Unported: Creative Commons Attribution-NonCommercial-ShareAlike 3.0'), 'CC-BY-NC-SA-3.0');
	assert.equal(identify('You may look but not touch.'), 'other');
});

test('groups come from the code: declared and used, comments left out', () => {
	const main = `uniform vec2 touch; uniform vec3 gravity; uniform float micAmplitude; uniform float time;
// uniform vec4 date;
uniform float battery; /* daytime is not used */ uniform vec3 daytime;
void main() { vec2 t = touch; float b = battery; }`;
	const uses = usedBuiltins([{ file: 'main.frag', text: main }, { file: 'lib.glsl', text: 'float f() { return micAmplitude; }' }]);
	assert.deepEqual(groupsOf(uses, 2), ['touch', 'sound', 'phone', 'multipass']);
	assert.ok(!uses.has('gravity'));
	assert.ok(!uses.has('daytime'));
});

test('picks: headings, links by id or by the address at the author\'s host', () => {
	const lists = parsePicks(`# Picks
- [x](anton/Ink)
## Calm
- [Ink](https://github.com/A/R/tree/main/ex/Ink) one
- [H](https://github.com/A/R/blob/main/ex/Horizon.frag)
`);
	assert.deepEqual(lists.map(({ heading, links }) => [heading, links.length]), [['Calm', 2]]);
	const authors = [{ name: 'anton', address: 'https://github.com/A/R/tree/main/ex' }];
	assert.equal(pickId('https://github.com/A/R/tree/main/ex/Ink/', authors), 'anton/Ink');
	assert.equal(pickId('https://github.com/A/R/blob/main/ex/Back%20camera.frag', authors), 'anton/Back camera');
	assert.equal(pickId('anton/Ink', authors), 'anton/Ink');
	assert.equal(pickId('nobody/Ink', authors), null);
	assert.equal(pickId('https://elsewhere.example/x', authors), null);
});

test('new: newest first, and one author does not fill a row', () => {
	const entry = (id: string, since: string, likes = 0) => ({ id, author: id.slice(0, 1), since, changed: since, likes });
	const ids = (entries: { id: string }[]) => entries.map(({ id }) => id);
	const ofOne = [entry('a/1', '2026-03-05'), entry('a/2', '2026-03-05'), entry('a/3', '2026-03-04'), entry('a/4', '2026-03-04')];
	const all = [...ofOne, entry('b/1', '2026-03-01'), entry('c/1', '2026-03-01')];
	assert.deepEqual(ids(newestFirst(all)), ['a/1', 'a/2', 'a/3', 'b/1', 'a/4', 'c/1']);
	assert.deepEqual(ids(newestFirst(ofOne)), ['a/1', 'a/2', 'a/3', 'a/4'], 'nobody else is waiting: the row goes on');
	assert.deepEqual(ids(popularFirst([entry('a/1', '2026-01-01'), entry('b/1', '2026-01-01', 3)])), ['b/1', 'a/1']);
});

test('versions.json: one line for each author and shader, sorted', () => {
	const record = (author: string): ShaderRecord => ({
		since: '2026-01-01', author, commit: 'c', checks: 1, sha256: 's', file: 'f', calm: true,
		changed: '2026-01-01', likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null,
	});
	const versions: Versions = {
		version: 1,
		authors: { b: { address: 'https://x', commit: null, checks: null }, a: { address: 'https://y', commit: 'c', checks: 1 } },
		shaders: { 'b/z': record('b'), 'a/y': record('a') },
		moved: { 'q/old': 'q/new' },
	};
	const text = formatVersions(versions);
	assert.deepEqual(JSON.parse(text), versions);
	const lines = text.split('\n');
	assert.ok(lines.includes('"a": {"address":"https://y","checks":1,"commit":"c"},'), text);
	assert.ok(lines.findIndex(line => line.startsWith('"a/y"')) < lines.findIndex(line => line.startsWith('"b/z"')));
});

test('the sandbox follows no symbolic link, on any component', () => {
	const dir = tmp('community-sandbox-');
	fs.mkdirSync(path.join(dir, 'real'));
	fs.writeFileSync(path.join(dir, 'real/x.glsl'), 'x');
	fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'));
	fs.symlinkSync(path.join(dir, 'real/x.glsl'), path.join(dir, 'x2.glsl'));
	const sandbox = new Sandbox(dir);
	assert.equal(sandbox.kind('real/x.glsl'), 'file');
	assert.equal(sandbox.kind('real/none'), null);
	assert.throws(() => sandbox.kind('link/x.glsl'), /symbolic link/);
	assert.throws(() => sandbox.kind('x2.glsl'), /symbolic link/);
	assert.throws(() => sandbox.bytes('x2.glsl'), /symbolic link/);
});

test('a directive that cannot be gets its sentence, whatever its words are', () => {
	const errors = (directive: string) => {
		const dir = tmp('community-directive-');
		fs.writeFileSync(path.join(dir, 'a.frag'), `#pragma se ${directive}\nuniform sampler2D toString;\nvoid main() {}\n`);
		return loadShader(new Sandbox(dir), 'a.frag').errors?.map(error => error.message);
	};
	// Names that every JavaScript object has.
	assert.deepEqual(errors('input filter=linear toString=1'), ['unknown option "toString" of se input', '"toString" is not an engine sampler; give a path']);
	assert.deepEqual(errors('constructor filter=linear'), ['unknown host command "constructor": se input or se target']);
	// One mistake, one sentence: the path without quotes is not looked for.
	assert.deepEqual(errors('target initial=seed.png'), ['initial= takes a quoted path']);
});

test('the field the page pretends points into the ground, as it does in the north', () => {
	const [inclination = 0] = PHONE.inclination;
	assert.ok(Math.abs(inclination + 1.1) < 0.05, `${inclination}: about -1.1 in central Europe`);
	// SensorManager.getInclination reads it back from the matrix, which is column by column here.
	const { inclinationMatrix: m } = PHONE;
	assert.ok(Math.abs(Math.atan2(m[7] ?? 0, m[4] ?? 0) - inclination) < 1e-9);
});
