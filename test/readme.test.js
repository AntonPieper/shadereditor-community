'use strict';
// The README reader against ShaderEditor's own tests (ReadmeTest.java): the same cases, the same answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { sections, HEAD } = require('../build/readme');

const NAMES = new Set(['Shapes.frag', 'Loop.frag', 'Horizon.frag', 'Ink', 'lib', 'textures', 'Grüße.frag', 'a b.frag', 'README.md']);
const names = sections_ => sections_.map(s => ({ heading: s.heading, entries: s.entries.map(e => [e.entry, e.line]) }));

test('headings, order and lines', () => {
	const s = sections(`# Examples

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
	assert.equal(s.length, 3);
	assert.deepEqual(names(s)[0], { heading: 'Start here', entries: [['Shapes.frag', 'Touch the screen; the orbit moves'], ['Loop.frag', 'Rotate to restart']] });
	assert.deepEqual(names(s)[1].entries, [['Horizon.frag', 'Swipe home screen pages'], ['Ink', 'Tilt the phone; the ink drifts downhill']]);
	assert.equal(s[2].entries[1].entry, 'textures');
});

test('links that are not an entry directly in the folder count for nothing, and nothing is an error', () => {
	const s = sections(`## Links
- [Site](https://example.com) the web
- [Deep](lib/sdf.glsl) too deep
- [Gone](gone.frag) not there
- ![Picture](textures/noise.png)
Some text with [Loop](Loop.frag) in it.
### Not a section
- [Loop](Loop.frag)
`, NAMES);
	assert.deepEqual(names(s), [{ heading: 'Links', entries: [['Loop.frag', null]] }]);
	assert.deepEqual(sections('# Title\n\nNo links.\n', NAMES), []);
	assert.deepEqual(sections('', NAMES), []);
});

test('other list marks, encoded names, a dash or colon before the line', () => {
	const e = names(sections(`* [Grüße](Gr%C3%BC%C3%9Fe.frag) — greetings
1. [A b](<a b.frag>): spaced
2) [Ink](./Ink/ "the ink") - ink
+ [Loop](Loop.frag)
`, NAMES))[0].entries;
	assert.deepEqual(e, [['Grüße.frag', 'greetings'], ['a b.frag', 'spaced'], ['Ink', 'ink'], ['Loop.frag', null]]);
});

test('an entry linked twice counts where it is first linked; items before any heading form a section without one', () => {
	const s = sections(`- [Loop](Loop.frag) first
## Again
- [Loop](Loop.frag) second
- [Shapes](Shapes.frag)
`, NAMES);
	assert.deepEqual(names(s), [{ heading: null, entries: [['Loop.frag', 'first']] }, { heading: 'Again', entries: [['Shapes.frag', null]] }]);
});

test('a fenced code block is text, not a list', () => {
	assert.deepEqual(sections('# How\n\n```markdown\n## Start here\n- [Loop](Loop.frag) Rotate\n```\n', NAMES), []);
	assert.equal(sections('~~~\n- [Loop](Loop.frag)\n~~~\n- [Shapes](Shapes.frag)\n', NAMES)[0].entries[0].entry, 'Shapes.frag');
});

test('closing hashes are no part of the heading', () => {
	assert.equal(sections('## Start here ##\n- [Shapes](Shapes.frag) Touch\n', NAMES)[0].heading, 'Start here');
	assert.equal(sections('## C# notes\n- [Shapes](Shapes.frag) Touch\n', NAMES)[0].heading, 'C# notes');
});

test('a long fence is not ended by a shorter one', () => {
	const a = new Set(['a.frag']);
	assert.deepEqual(sections('````markdown\n```\n## Fake\n- [A](a.frag)\n```\n````\n', a), []);
	assert.equal(sections('~~~~\n~~~\n~~~~\n## Real\n- [A](a.frag)\n', a).length, 1);
});

test('where nothing follows the link, the next line that is text is its line', () => {
	const e = sections('- [Ink](Ink/)\n\n  Three passes and a seed\n- [Loop](Loop.frag)\n## Next\n', NAMES)[0].entries;
	assert.deepEqual(e.map(x => [x.entry, x.line]), [['Ink', 'Three passes and a seed'], ['Loop.frag', null]]);
	// not a heading, a list item, a link or a code fence
	assert.equal(sections('- [Ink](Ink/)\n- [Loop](Loop.frag)\n', NAMES)[0].entries[0].line, null);
	assert.equal(sections('- [Ink](Ink/)\n[x](y)\n', NAMES)[0].entries[0].line, null);
	assert.equal(sections('- [Ink](Ink/)\n```\ncode\n```\n', NAMES)[0].entries[0].line, null);
});

test('the text of the link is kept, a byte order mark and windows line ends are no matter', () => {
	const s = sections('\uFEFF## A\r\n- [Back camera](Back%20camera.frag) Turn\r\n', new Set(['Back camera.frag']));
	assert.deepEqual(s, [{ heading: 'A', entries: [{ entry: 'Back camera.frag', text: 'Back camera', line: 'Turn' }] }]);
});

test('a no-break space is no blank, as in Java', () => {
	assert.deepEqual(sections('-\u00a0[Loop](Loop.frag) x\n', NAMES), []);
	assert.equal(sections('- [Loop](Loop.frag)\u00a0x\n', NAMES)[0].entries[0].line, '\u00a0x'.replace(/^\u00a0/, '\u00a0'));
});

test('the head of a README is 64 KiB', () => { assert.equal(HEAD, 65536); });
