// What the site costs when there are thousands of shaders: 5,000 made-up entries of typical length
// through the same writer. `SIZES=1 node --test test/sizes.test.ts` prints the sizes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import type { Entry, ListPage } from '../format/site.ts';
import { GROUPS } from '../build/groups.ts';
import { SUBJECTS } from '../build/subjects.ts';
import { PAGE, writeLists } from '../build/lists.ts';
import { Previous, Site } from '../build/site.ts';
import { read, tmp } from './helpers.ts';

const SHADERS = 5000;
const AUTHORS = 500;

const hex = (seed: number, length: number): string => (seed * 2654435761).toString(16).padStart(8, '0').repeat(Math.ceil(length / 8)).slice(0, length);

function makeEntry(i: number): Entry {
	const author = `author${i % AUTHORS}`;
	const name = `Shader number ${i}`.slice(0, 20 + (i % 15));
	const file = `${author}-shader-number-${i}-${hex(i, 8)}`;
	return {
		id: `${author}/${name}`,
		name,
		line: 'A sentence of about the length people write, to say what it does'.slice(0, 40 + (i % 60)),
		author,
		repository: `https://github.com/${author}/shaders/tree/main/glsl`,
		commit: hex(i, 40),
		code: `https://github.com/${author}/shaders/blob/${hex(i, 40)}/glsl/${name}.frag`,
		entry: `${name}.frag`,
		licence: ['MIT', 'CC0-1.0', 'other'][i % 3] ?? 'other',
		licenceText: `licences/${hex(i % 40, 12)}.txt`,
		groups: GROUPS.filter((_, bit) => (i >> bit) % 3 === 0).slice(0, 3),
		subject: SUBJECTS[i % 7] ?? null,
		folder: name,
		passes: 1 + (i % 3),
		picture: `pictures/${file}.webp`,
		square: `pictures/${file}-sq.webp`,
		run: `runs/${file}.json`,
		zip: { url: `zips/${file}.zip`, bytes: 1000 + i, sha256: hex(i + 1, 64) },
		likes: 0,
		dislikes: 0,
		comments: 0,
		opens: 0,
		talk: null,
		since: '2026-12-20',
		changed: '2026-12-20',
	};
}

test('5,000 shaders: the index stays small, a page holds 50, the search file and the whole list are small', () => {
	const dir = tmp('community-sizes-');
	const entries = Array.from({ length: SHADERS }, (_, i) => makeEntry(i));
	const picks = [{ heading: 'Calm', ids: entries.slice(0, 6).map(entry => entry.id) }];
	const authors = [...new Set(entries.map(entry => entry.author))];
	writeLists(new Site(dir, new Previous(null)), { entries, picks, groups: GROUPS, moved: {}, authors, add: null, report: null });

	const size = (file: string): number => fs.statSync(path.join(dir, file)).size;
	const sizes = { index: size('index.json'), search: size('search.json'), all: size('all.json'), allPacked: gzipSync(fs.readFileSync(path.join(dir, 'all.json'))).length, page: size('lists/new-1.json'), pages: fs.readdirSync(path.join(dir, 'lists')).length };
	const searchOfThousand = sizes.search * 1000 / SHADERS;
	if (process.env.SIZES) console.log(sizes, 'search for 1,000:', Math.round(searchOfThousand), 'bytes per 1,000 entries');
	assert.ok(sizes.index < 20 * 1024, `index.json ${sizes.index}`);
	assert.ok(searchOfThousand < 250 * 1024, `search.json for 1,000 shaders ${searchOfThousand}`);
	const allOfThousand = sizes.all * 1000 / SHADERS;
	assert.ok(allOfThousand < 600 * 1024, `all.json for 1,000 shaders ${allOfThousand}`);
	assert.ok(sizes.page < 60 * 1024, `a page ${sizes.page}`);
	assert.equal(read<ListPage>(path.join(dir, 'lists/new-100.json')).shaders.length, PAGE);
	assert.equal(read<ListPage>(path.join(dir, 'lists/new-1.json')).pages, SHADERS / PAGE);
});
