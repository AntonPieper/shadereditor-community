// The words a shader is found by (words.ts, java/words), and how the search page matches them (pages/src/scripts/tags.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { languageOf, plainTag, tagsMeant } from '../pages/src/scripts/tags.ts';
import { MOST_OF_TAG, MOST_TAGS, namesOf, tagsOf } from '../build/words.ts';

const files = (texts: Record<string, string | Buffer>): Map<string, Buffer> => new Map(Object.entries(texts).map(([rel, text]) => [rel, Buffer.from(text)]));

test('a shader has its author\'s words, then what its code says, the file that runs first', () => {
	const shader = files({
		'lib/noise/noise.glsl': '/// #library\n',
		'Sea/a.frag': '/// #night\n',
		'Sea/main.frag': '/// #Wasser #seagull\n#include <noise/noise.glsl>\nuniform vec2 touch;\nvoid main() { float x = touch.x; }\n',
		'LICENSE': '#not',
		'README.md': '/// #not\n',
	});
	assert.deepEqual(tagsOf(shader, 'Sea/main.frag'), ['water', 'seagull', 'noise', 'touch', 'night']);
});

test('a hostile file costs nothing: a million words, a word without end, broken characters', () => {
	const many = `/// ${Array.from({ length: 1_000_000 }, (_, i) => `#w${i}`).join(' ')}\n`;
	const words = tagsOf(files({ 'a.frag': many }), 'a.frag');
	assert.deepEqual(words, Array.from({ length: MOST_TAGS }, (_, i) => `w${i}`));
	const long = tagsOf(files({ 'a.frag': `/// #${'x'.repeat(MOST_OF_TAG + 1)} #ok\n` }), 'a.frag');
	assert.deepEqual(long, ['ok']);
	const lines = Array.from({ length: 10_000 }, (_, i) => `/// #word${i}x`).join('\n');
	assert.equal(tagsOf(files({ 'a.frag': lines }), 'a.frag').length, MOST_TAGS);
	const broken = Buffer.concat([Buffer.from('/// #good\n/// #'), Buffer.from([0xff, 0xc0, 0x80]), Buffer.from('\n')]);
	assert.deepEqual(tagsOf(files({ 'a.frag': broken }), 'a.frag'), ['good']);
});

test('the table\'s words have their names; any other word has none', () => {
	assert.deepEqual(namesOf(['water', 'seagull', '3D', 'water']), { water: ['water', 'Wasser', 'вода', 'вода', '水', '水'] });
	assert.deepEqual(namesOf([]), {});
});

test('a typed word means the tags the app means by it', () => {
	const words = namesOf(['water', 'raymarching']);
	const tags = ['water', 'raymarching', 'seagull', 'über'];
	const meant = (typed: string, language = 1): string[] => tagsMeant(typed, tags, words, language);
	assert.deepEqual(meant('wasser'), ['Wasser']);
	assert.deepEqual(meant('вода', 0), ['water']);
	assert.deepEqual(meant('水', 4), ['水']);
	assert.deepEqual(meant('ray marching'), ['Raymarching']);
	assert.deepEqual(meant('Uber'), ['über']);
	assert.deepEqual(meant('#s'), ['seagull']);
	assert.deepEqual(meant('s'), []);
	assert.deepEqual(meant('#').length, 4);
	assert.deepEqual(meant('😀'), []);
	assert.deepEqual(meant('#!'), []);
	assert.deepEqual(tagsMeant('__proto__', ['constructor'], {}, 0), []);
	assert.deepEqual(tagsMeant('constr', ['constructor'], {}, 0), ['constructor']);
	assert.equal(plainTag('Ray-Marching'), 'raymarching');
	assert.equal(plainTag('й'), 'й'.normalize('NFKD'));
	assert.deepEqual(['de-CH', 'ru', 'uk-UA', 'zh-CN', 'zh-TW', 'zh-Hant', 'zh-Hans-HK', 'fr'].map(languageOf), [1, 2, 3, 4, 5, 5, 4, 0]);
});
