// The README reader against ShaderEditor's own tests (ReadmeTest.java): the same cases, the same answers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HEAD, sections, type ReadmeEntry, type ReadmeSection } from '../build/readme.ts';
import { present } from './helpers.ts';

const NAMES = new Set(['Shapes.frag', 'Loop.frag', 'Horizon.frag', 'Ink', 'lib', 'textures', 'Grüße.frag', 'a b.frag', 'README.md']);

/** The sections as a heading and pairs of an entry and its line. */
const pairs = (found: ReadmeSection[]) => found.map(({ heading, entries }) => ({ heading, entries: entries.map(({ entry, line }) => [entry, line]) }));
/** The entries of the first section. */
const firstEntries = (text: string, names: ReadonlySet<string> = NAMES): ReadmeEntry[] => present(sections(text, names)[0]).entries;

test('headings, order and lines', () => {
	const found = sections(`# Examples

Each example maps one group of inputs to a picture.

## Start here
- [Shapes](Shapes.frag) Touch the screen; the orbit moves
- [Loop](Loop.frag) Rotate to restart

## Wallpapers
- [Horizon](Horizon.frag) Swipe home screen pages
- [Ink](Ink/) Tilt the phone; the ink drifts downhill

## Shared files
- [lib](lib/) Code the examples include
- [textures](textures) Pictures the examples read
`, NAMES);
	assert.equal(found.length, 3);
	assert.deepEqual(pairs(found)[0], { heading: 'Start here', entries: [['Shapes.frag', 'Touch the screen; the orbit moves'], ['Loop.frag', 'Rotate to restart']] });
	assert.deepEqual(pairs(found)[1]?.entries, [['Horizon.frag', 'Swipe home screen pages'], ['Ink', 'Tilt the phone; the ink drifts downhill']]);
	assert.equal(found[2]?.entries[1]?.entry, 'textures');
});

test('links that are not an entry directly in the folder count for nothing, and nothing is an error', () => {
	const found = sections(`## Links
- [Site](https://example.com) the web
- [Deep](lib/sdf.glsl) too deep
- [Gone](gone.frag) not there
- ![Picture](textures/noise.png)
Some text with [Loop](Loop.frag) in it.
### Not a section
- [Loop](Loop.frag)
`, NAMES);
	assert.deepEqual(pairs(found), [{ heading: 'Links', entries: [['Loop.frag', null]] }]);
	assert.deepEqual(sections('# Title\n\nNo links.\n', NAMES), []);
	assert.deepEqual(sections('', NAMES), []);
});

test('other list marks, encoded names, a dash or colon before the line', () => {
	const entries = firstEntries(`* [Grüße](Gr%C3%BC%C3%9Fe.frag) — greetings
1. [A b](<a b.frag>): spaced
2) [Ink](./Ink/ "the ink") - ink
+ [Loop](Loop.frag)
`);
	assert.deepEqual(entries.map(({ entry, line }) => [entry, line]), [['Grüße.frag', 'greetings'], ['a b.frag', 'spaced'], ['Ink', 'ink'], ['Loop.frag', null]]);
});

test('an entry linked twice counts where it is first linked; items before any heading form a section without one', () => {
	const found = sections(`- [Loop](Loop.frag) first
## Again
- [Loop](Loop.frag) second
- [Shapes](Shapes.frag)
`, NAMES);
	assert.deepEqual(pairs(found), [{ heading: null, entries: [['Loop.frag', 'first']] }, { heading: 'Again', entries: [['Shapes.frag', null]] }]);
});

test('a fenced code block is text, not a list', () => {
	assert.deepEqual(sections('# How\n\n```markdown\n## Start here\n- [Loop](Loop.frag) Rotate\n```\n', NAMES), []);
	assert.equal(firstEntries('~~~\n- [Loop](Loop.frag)\n~~~\n- [Shapes](Shapes.frag)\n')[0]?.entry, 'Shapes.frag');
});

test('closing hashes are no part of the heading', () => {
	assert.equal(sections('## Start here ##\n- [Shapes](Shapes.frag) Touch\n', NAMES)[0]?.heading, 'Start here');
	assert.equal(sections('## C# notes\n- [Shapes](Shapes.frag) Touch\n', NAMES)[0]?.heading, 'C# notes');
});

test('a long fence is not ended by a shorter one', () => {
	const a = new Set(['a.frag']);
	assert.deepEqual(sections('````markdown\n```\n## Fake\n- [A](a.frag)\n```\n````\n', a), []);
	assert.equal(sections('~~~~\n~~~\n~~~~\n## Real\n- [A](a.frag)\n', a).length, 1);
});

test('where nothing follows the link, the next line that is text is its line', () => {
	const entries = firstEntries('- [Ink](Ink/)\n\n  Three passes and a seed\n- [Loop](Loop.frag)\n## Next\n');
	assert.deepEqual(entries.map(({ entry, line }) => [entry, line]), [['Ink', 'Three passes and a seed'], ['Loop.frag', null]]);
	// not a heading, a list item, a link or a code fence
	assert.equal(firstEntries('- [Ink](Ink/)\n- [Loop](Loop.frag)\n')[0]?.line, null);
	assert.equal(firstEntries('- [Ink](Ink/)\n[x](y)\n')[0]?.line, null);
	assert.equal(firstEntries('- [Ink](Ink/)\n```\ncode\n```\n')[0]?.line, null);
});

test('the text of the link is kept, a byte order mark and windows line ends are no matter', () => {
	const found = sections('\uFEFF## A\r\n- [Back camera](Back%20camera.frag) Turn\r\n', new Set(['Back camera.frag']));
	assert.deepEqual(found, [{ heading: 'A', entries: [{ entry: 'Back camera.frag', text: 'Back camera', line: 'Turn' }] }]);
});

test('a no-break space is no blank, as in Java', () => {
	assert.deepEqual(sections('-\u00a0[Loop](Loop.frag) x\n', NAMES), []);
	assert.equal(firstEntries('- [Loop](Loop.frag)\u00a0x\n')[0]?.line, '\u00a0x');
});

test('the head of a README is 64 KiB', () => { assert.equal(HEAD, 65536); });

test('a folder is linked as "Ink/" or as "Ink/main.frag", the same shader, once', () => {
	const found = sections('- [Ink](Ink/main.frag) one\n- [Ink again](Ink/) two\n- [Loop](Loop.frag)\n- [Other](lib/main.frag/x)\n- [Bare](main.frag)\n- [Deep](Ink/flow.frag)\n', NAMES);
	assert.deepEqual(pairs(found), [{ heading: null, entries: [['Ink', 'one'], ['Loop.frag', null]] }]);
	assert.deepEqual(firstEntries('- [Ink](./Ink/main.frag "t")\n').map(({ entry }) => entry), ['Ink']);
	assert.deepEqual(firstEntries('- [Ink](Ink/main.frag)\n- [Ink](Ink/)\n').length, 1);
});
