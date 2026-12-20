'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { problem, tidy } = require('../build/text');
const { parseAuthors, splitAddress, resolveAddress } = require('../build/authors');
const { loadShader, resolveRef, nameProblem } = require('../build/project');
const { makeZip, namesProblem, crc32 } = require('../build/zip');
const { identify } = require('../build/licence');
const { groupsOf } = require('../build/groups');
const { parsePicks, pickId } = require('../build/picks');
const { spread, formatVersions, emptyVersions } = require('../build/store');
const { Sandbox } = require('../build/sandbox');
const { tmp } = require('./helpers');

test('text from strangers: no HTML, no control or direction characters, limited', () => {
	assert.equal(problem('Rain', 'the name', 10), null);
	assert.match(problem('<b>Rain</b>', 'the name', 40), /no HTML/);
	assert.match(problem('Ra\u0007in', 'the name', 40), /control character/);
	assert.match(problem('evil\u202etxt.exe', 'the name', 40), /direction/);
	assert.match(problem('a\u200bb', 'the name', 40), /shows nothing/);
	assert.match(problem('x'.repeat(41), 'the name', 40), /41 characters.*at most 40/);
	assert.match(problem('  ', 'the name', 40), /empty/);
	assert.equal(problem('Ça va 🌧️ نمی\u200cدانم', 'the name', 40), null, 'ZWJ and ZWNJ stay: scripts and emoji need them');
	assert.equal(tidy('  a \t b\n c '), 'a b c');
});

test('authors.md: lines of "- [name](https address)", the rest is for people', () => {
	const { authors, problems } = parseAuthors(`# Authors
Some text with [a link](https://example.com).
- [anna](https://git.example/anna/shaders)
- [Anna](https://git.example/other)
- [bad name!](https://git.example/x)
- [bob](http://git.example/insecure)
- [carol](https://user:pw@git.example/x)
- [dave](https://localhost/x)
* [erin](https://git.example/erin/s/tree/main/shaders)
`);
	assert.deepEqual(authors.map(a => a.name), ['anna', 'erin']);
	assert.equal(problems.length, 5);
	assert.match(problems[0], /authors\.md:4: the name "Anna" is taken/);
	assert.match(problems.join('\n'), /must be https/);
	assert.match(problems.join('\n'), /name or a password/);
});

test('an address as GitHub, GitLab and Forgejo show a folder, or any address git clones', () => {
	assert.deepEqual(splitAddress('https://github.com/o/r/tree/main/a/b'), { clone: 'https://github.com/o/r', rest: 'main/a/b' });
	assert.deepEqual(splitAddress('https://gitlab.com/g/s/r/-/tree/dev/x/'), { clone: 'https://gitlab.com/g/s/r', rest: 'dev/x' });
	assert.deepEqual(splitAddress('https://codeberg.org/o/r/src/branch/feat/x/y'), { clone: 'https://codeberg.org/o/r', rest: 'feat/x/y' });
	assert.deepEqual(splitAddress('https://example.org/o/r.git'), { clone: 'https://example.org/o/r.git', rest: null });
	assert.deepEqual(splitAddress('https://github.com/o/r/tree/main/My%20Shaders'), { clone: 'https://github.com/o/r', rest: 'main/My Shaders' });
});

test('a branch name may hold slashes: the repository says which branches it has', () => {
	const branches = () => ['main', 'integration', 'integration/project-mode'];
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/integration/project-mode/app/src', branches), { clone: 'https://h.example/o/r', branch: 'integration/project-mode', folder: 'app/src' });
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/integration/other', branches), { clone: 'https://h.example/o/r', branch: 'integration', folder: 'other' });
	assert.deepEqual(resolveAddress('https://h.example/o/r/tree/main', branches), { clone: 'https://h.example/o/r', branch: 'main', folder: '' });
	assert.deepEqual(resolveAddress('https://h.example/o/r', branches), { clone: 'https://h.example/o/r', branch: null, folder: '' });
	assert.match(resolveAddress('https://h.example/o/r/tree/nope/x', branches).error, /no branch/);
	assert.ok(resolveAddress('https://h.example/o/r/tree/main/%2e%2e/x', branches).error, 'a path that climbs out is no folder');
});

test('paths and names the app would refuse', () => {
	assert.equal(resolveRef('lib/noise.glsl', 'Ink/main.frag').rel, 'Ink/lib/noise.glsl');
	assert.equal(resolveRef('../lib/noise.glsl', 'Ink/main.frag').rel, 'lib/noise.glsl');
	assert.match(resolveRef('../../x.glsl', 'Ink/main.frag').error, /leaves the folder/);
	assert.match(resolveRef('/etc/passwd', 'a.frag').error, /absolute/);
	assert.match(resolveRef('C:/x', 'a.frag').error, /drive or an address/);
	assert.match(resolveRef('https://x/y', 'a.frag').error, /drive or an address/);
	assert.match(resolveRef('a\\b', 'a.frag').error, /backslash/);
	assert.match(resolveRef('.git/config', 'a.frag').error, /version-control|starts with a dot/);
	assert.match(resolveRef('.hidden.glsl', 'a.frag').error, /starts with a dot/);
	assert.match(resolveRef('a|b.glsl', 'a.frag').error, /character that no folder holds/);
	assert.match(nameProblem('x'.repeat(256)), /longer than a name/);
	assert.equal(nameProblem('Back camera.frag'), null);
});

test('the ZIP: what the app imports, the same bytes for the same files', () => {
	const files = new Map([['Ink/main.frag', Buffer.from('void main(){}\n'.repeat(50))], ['LICENSE', Buffer.from('MIT')], ['lib/n.glsl', Buffer.alloc(0)]]);
	const a = makeZip(files, '2026-12-20'), b = makeZip(new Map([...files].reverse()), '2026-12-20');
	assert.ok(a.equals(b), 'sorted names, fixed time');
	// end record: ends where the bytes end, lists all entries (LibraryImport.Tail.entries)
	const end = a.length - 22;
	assert.equal(a.readUInt32LE(end), 0x06054b50);
	assert.equal(a.readUInt16LE(end + 10), 3);
	assert.equal(a.readUInt16LE(end + 20), 0, 'no comment');
	assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
	assert.equal(namesProblem(['a/b.frag', 'LICENSE']), null);
	assert.match(namesProblem(['A.glsl', 'a.glsl']), /differ only by case/);
	assert.match(namesProblem(['lib', 'lib/x.glsl']), /file and a folder/);
	assert.match(namesProblem(['Lib/x.glsl', 'lib/y.glsl']), /differ only by case/);
	assert.match(namesProblem(['a/.hidden']), /starts with a dot/);
});

test('licences are told by their text, else "other"', () => {
	const mit = fs.readFileSync(path.join(__dirname, '..', 'LICENSE'), 'utf8');
	assert.equal(identify(mit), 'MIT');
	assert.equal(identify('Apache License\nVersion 2.0, January 2004'), 'Apache-2.0');
	assert.equal(identify('GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007'), 'GPL-3.0');
	assert.equal(identify('Attribution-NonCommercial-ShareAlike 3.0 Unported: Creative Commons Attribution-NonCommercial-ShareAlike 3.0'), 'CC-BY-NC-SA-3.0');
	assert.equal(identify('You may look but not touch.'), 'other');
});

test('groups come from the code: declared and used, comments left out', () => {
	const code = [{ file: 'main.frag', text: `uniform vec2 touch; uniform vec3 gravity; uniform float micAmplitude; uniform float time;
// uniform vec4 date;
uniform float battery; /* daytime is not used */ uniform vec3 daytime;
void main() { vec2 t = touch; float b = battery; }` }, { file: 'lib.glsl', text: 'float f() { return micAmplitude; }' }];
	const g = groupsOf(code, 2);
	assert.deepEqual(g.groups, ['touch', 'sound', 'phone', 'multipass']);
	assert.ok(!g.uses.has('gravity') && !g.uses.has('daytime'));
});

test('picks: headings, links by id or by the address at the author\'s host', () => {
	const authors = [{ name: 'anton', address: 'https://github.com/A/R/tree/main/ex' }];
	assert.deepEqual(parsePicks('# Picks\n- [x](anton/Ink)\n## Calm\n- [Ink](https://github.com/A/R/tree/main/ex/Ink) one\n- [H](https://github.com/A/R/blob/main/ex/Horizon.frag)\n').map(p => [p.heading, p.links.length]), [['Calm', 2]]);
	assert.equal(pickId('https://github.com/A/R/tree/main/ex/Ink/', authors), 'anton/Ink');
	assert.equal(pickId('https://github.com/A/R/blob/main/ex/Back%20camera.frag', authors), 'anton/Back camera');
	assert.equal(pickId('anton/Ink', authors), 'anton/Ink');
	assert.equal(pickId('nobody/Ink', authors), null);
	assert.equal(pickId('https://elsewhere.example/x', authors), null);
});

test('new: newest first, and one author does not fill a row', () => {
	const e = (id, author, since) => ({ id, author, since, changed: since, likes: 0 });
	const list = [e('a/1', 'a', '2026-03-05'), e('a/2', 'a', '2026-03-05'), e('a/3', 'a', '2026-03-04'), e('a/4', 'a', '2026-03-04'), e('b/1', 'b', '2026-03-01'), e('c/1', 'c', '2026-03-01')];
	assert.deepEqual(spread(list, false).map(x => x.id), ['a/1', 'a/2', 'a/3', 'b/1', 'a/4', 'c/1']);
	// nobody else waiting: the row goes on
	assert.deepEqual(spread(list.slice(0, 4), false).map(x => x.id), ['a/1', 'a/2', 'a/3', 'a/4']);
	assert.deepEqual(spread([{ ...e('a/1', 'a', '2026-01-01'), likes: 0 }, { ...e('b/1', 'b', '2026-01-01'), likes: 3 }], true).map(x => x.id), ['b/1', 'a/1']);
});

test('versions.json: one line for each author and shader, sorted', () => {
	const v = emptyVersions();
	v.authors.b = { address: 'https://x', commit: null, checks: null }; v.authors.a = { address: 'https://y', commit: 'c', checks: 1 };
	v.shaders['b/z'] = { since: 'x', author: 'b' }; v.shaders['a/y'] = { author: 'a', since: 'y' };
	v.moved['q/old'] = 'q/new';
	const text = formatVersions(v);
	assert.deepEqual(JSON.parse(text), { version: 1, authors: { a: v.authors.a, b: v.authors.b }, shaders: { 'a/y': v.shaders['a/y'], 'b/z': v.shaders['b/z'] }, moved: v.moved });
	const lines = text.split('\n');
	assert.ok(lines.indexOf('"a": {"address":"https://y","checks":1,"commit":"c"},') > 0, text);
	assert.ok(lines.findIndex(l => l.startsWith('"a/y"')) < lines.findIndex(l => l.startsWith('"b/z"')));
});

test('the sandbox follows no symbolic link, on any component', () => {
	const dir = tmp('sb-'); fs.mkdirSync(path.join(dir, 'real')); fs.writeFileSync(path.join(dir, 'real/x.glsl'), 'x');
	fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link')); fs.symlinkSync(path.join(dir, 'real/x.glsl'), path.join(dir, 'x2.glsl'));
	const sb = new Sandbox(dir);
	assert.equal(sb.kind('real/x.glsl'), 'file');
	assert.equal(sb.kind('real/none'), null);
	assert.throws(() => sb.kind('link/x.glsl'), /symbolic link/);
	assert.throws(() => sb.kind('x2.glsl'), /symbolic link/);
	assert.throws(() => sb.bytes('x2.glsl'), /symbolic link/);
});

test('a directive that cannot be gets its sentence, whatever its words are', () => {
	const errors = directive => {
		const dir = tmp('community-directive-');
		fs.writeFileSync(path.join(dir, 'a.frag'), `#pragma se ${directive}\nuniform sampler2D toString;\nvoid main() {}\n`);
		return loadShader(new Sandbox(dir), 'a.frag').errors.map(e => e.message);
	};
	// names that every JavaScript object has
	assert.deepEqual(errors('input filter=linear toString=1'), ['unknown option "toString" of se input', '"toString" is not an engine sampler; give a path']);
	assert.deepEqual(errors('constructor filter=linear'), ['unknown host command "constructor": se input or se target']);
	// one mistake, one sentence: the path without quotes is not looked for
	assert.deepEqual(errors('target initial=seed.png'), ['initial= takes a quoted path']);
});
