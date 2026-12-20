'use strict';
// What the site costs when there are thousands of shaders: 5,000 made-up entries of typical length
// through the same writer. `node test/sizes.test.js` prints the sizes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Site, Previous, writeSite, PAGE } = require('../build/store');
const { GROUPS } = require('../build/groups');
const { tmp } = require('./helpers');

const N = 5000, AUTHORS = 500;
const hex = (i, n) => (i * 2654435761).toString(16).padStart(8, '0').repeat(Math.ceil(n / 8)).slice(0, n);
const entry = i => {
	const author = `author${i % AUTHORS}`, name = `Shader number ${i}`.slice(0, 20 + (i % 15));
	return {
		id: `${author}/${name}`, name, line: 'A sentence of about the length people write, to say what it does'.slice(0, 40 + (i % 60)), author,
		repository: `https://github.com/${author}/shaders/tree/main/glsl`, commit: hex(i, 40), licence: ['MIT', 'CC0-1.0', 'other'][i % 3], licenceText: `licences/${hex(i % 40, 12)}.txt`,
		groups: GROUPS.filter((_, k) => (i >> k) % 3 === 0).slice(0, 3), passes: 1 + (i % 3),
		picture: `pictures/${author}-shader-number-${i}-${hex(i, 8)}.webp`, square: `pictures/${author}-shader-number-${i}-${hex(i, 8)}-sq.webp`,
		run: `runs/${author}-shader-number-${i}-${hex(i, 8)}.json`,
		zip: { url: `zips/${author}-shader-number-${i}-${hex(i, 8)}.zip`, bytes: 1000 + i, sha256: hex(i + 1, 64) },
		likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null, since: '2026-12-20', changed: '2026-12-20',
	};
};

test('5,000 shaders: the index stays small, a page holds 50, the search file is small', () => {
	const dir = tmp('community-sizes-');
	const entries = Array.from({ length: N }, (_, i) => entry(i));
	const picks = [{ heading: 'Calm', ids: entries.slice(0, 6).map(e => e.id) }];
	writeSite(new Site(dir, new Previous(null)), { entries, picks, groups: GROUPS, moved: {}, authors: [...new Set(entries.map(e => e.author))] });
	const size = f => fs.statSync(path.join(dir, f)).size;
	const sizes = { index: size('index.json'), search: size('search.json'), page: size('lists/new-1.json'), pages: fs.readdirSync(path.join(dir, 'lists')).length };
	if (require.main === module || process.env.SIZES) console.log(sizes, 'search for 1,000:', Math.round(sizes.search * 1000 / N), 'bytes per 1,000 entries');
	assert.ok(sizes.index < 20 * 1024, `index.json ${sizes.index}`);
	assert.ok(sizes.search * 1000 / N < 200 * 1024, `search.json for 1,000 shaders ${sizes.search * 1000 / N}`);
	assert.ok(sizes.page < 60 * 1024, `a page ${sizes.page}`);
	assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lists/new-100.json'), 'utf8')).shaders.length, PAGE);
	assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'lists/new-1.json'), 'utf8')).pages, N / PAGE);
});
