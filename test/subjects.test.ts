// The rules of subjects and folders (FORMAT.md, Subjects): what no repository and no browser is needed for.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { AllFile, Entry, Index, ListPage, SearchFile, Subject } from '../format/site.ts';
import { GROUPS } from '../build/groups.ts';
import { PAGE, writeLists } from '../build/lists.ts';
import { nameProblem, validName } from '../build/names.ts';
import { Previous, Site } from '../build/site.ts';
import { assignFolders, subjectOf, SUBJECTS } from '../build/subjects.ts';
import { emptyVersions, type Versions } from '../build/versions.ts';
import { present, read, tmp } from './helpers.ts';

function entry(id: string, name: string, more: Partial<Entry> = {}): Entry {
	const author = id.slice(0, id.indexOf('/'));
	return {
		id, name, line: '', author, repository: 'https://git.test/x', commit: 'c', code: null, entry: `${id.slice(id.indexOf('/') + 1)}.frag`, licence: 'MIT', licenceText: 'licences/x.txt', groups: [], subject: 'patterns', folder: '',
		passes: 1, picture: 'p', square: 's', run: null, zip: { url: 'z', bytes: 1, sha256: 'x' },
		likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null, since: '2026-01-01', changed: '2026-01-01', ...more,
	};
}

/** The folders assigned to entries, by id; `versions` is what the build remembered. */
function foldersOf(entries: Entry[], versions: Versions = emptyVersions()): Record<string, string> {
	assignFolders(entries, versions);
	return Object.fromEntries(entries.map(one => [one.id, one.folder]));
}

/** What a build remembers of a run: a record for every shader. */
function remember(entries: Entry[]): Versions {
	const versions = emptyVersions();
	for (const { id, author, folder, subject } of entries) {
		versions.shaders[id] = { author, commit: 'c', checks: 1, sha256: 's', file: 'f', calm: true, subject, folder, since: '', changed: '', likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null };
	}
	return versions;
}

test('a heading names a subject by its words: case, "&" and "and" do not count', () => {
	const found = (heading: string | null): Subject | null => subjectOf(heading);
	assert.equal(found('Wallpapers'), 'wallpapers');
	assert.equal(found('WALLPAPERS'), 'wallpapers');
	assert.equal(found('Touch & tilt'), 'touch-and-tilt');
	assert.equal(found('touch and tilt'), 'touch-and-tilt');
	assert.equal(found('Touch&Tilt'), 'touch-and-tilt');
	assert.equal(found('  First   steps '), 'first-steps');
	assert.equal(found('3D'), '3d');
	assert.equal(found('3d'), '3d');
	assert.equal(found('Simulations'), 'simulations');
	assert.equal(found('Patterns'), 'patterns');
	for (const other of ['Calm', 'Live wallpaper', 'Wallpaper', '3D shapes', 'Touch', 'Touch & tilt & more', '', null]) assert.equal(found(other), null, String(other));
});

test('a folder is the name, made valid by the rules for names', () => {
	assert.equal(validName('Rain'), 'Rain');
	assert.equal(validName('a:b/c*d'), 'a_b_c_d');
	assert.equal(validName('.hidden'), 'hidden');
	assert.equal(validName('  '), 'Shader');
	assert.equal(validName('...'), 'Shader');
	assert.equal(validName('x\u202ey\u0007'), 'x_y_');
	assert.equal(validName('é'.repeat(150)).length, 100);
	assert.ok(Buffer.byteLength(validName('日本'.repeat(80))) <= 200);
	for (const name of ['Rain', 'a:b', '.x', 'a|b', 'x\u200by', '日本'.repeat(80), '/']) assert.equal(nameProblem(validName(name)), null, name);
});

test('folders: unique in a subject whatever the case; the one listed first keeps the name', () => {
	const entries = [
		entry('tomoko/Rain', 'Rain', { since: '2026-02-01' }),
		entry('anna/rain', 'rain', { since: '2026-01-01' }),
		entry('bob/RAIN', 'RAIN', { since: '2026-01-01' }),
		entry('anna/Rain2', 'Rain', { since: '2026-03-01' }),
		entry('tomoko/Rain2', 'Rain', { since: '2026-03-01' }),
		entry('tomoko/Rain3', 'Rain', { since: '2026-03-02' }),
	];
	assert.deepEqual(foldersOf(entries), {
		'anna/rain': 'rain', 'bob/RAIN': 'RAIN by bob', 'tomoko/Rain': 'Rain by tomoko',
		'anna/Rain2': 'Rain by anna', 'tomoko/Rain2': 'Rain by tomoko 2', 'tomoko/Rain3': 'Rain by tomoko 3',
	});
});

test('folders: names that are the same only once made valid; another subject is another namespace; no subject is one', () => {
	const entries = [
		entry('a/1', 'a:b', { since: '2026-01-01' }),
		entry('a/2', 'a_b', { since: '2026-01-02' }),
		entry('b/1', 'a?b', { since: '2026-01-03' }),
		entry('c/1', 'a_b', { subject: '3d' }),
		entry('c/2', 'x', { subject: null }),
		entry('c/3', 'X', { subject: null }),
	];
	assert.deepEqual(foldersOf(entries), { 'a/1': 'a_b', 'a/2': 'a_b by a', 'b/1': 'a_b by b', 'c/1': 'a_b', 'c/2': 'x', 'c/3': 'X by c' });
});

test('folders: a folder changes only when it must', () => {
	const first = [entry('tomoko/Rain', 'Rain', { since: '2026-01-01' }), entry('anna/Rain', 'Rain', { since: '2026-02-01' })];
	assert.deepEqual(foldersOf(first), { 'tomoko/Rain': 'Rain', 'anna/Rain': 'Rain by anna' });
	const versions = remember(first);

	// the one that had the name goes: the other keeps what it has
	const alone = [entry('anna/Rain', 'Rain', { since: '2026-02-01' })];
	assert.deepEqual(foldersOf(alone, versions), { 'anna/Rain': 'Rain by anna' });
	// ... and a new one gets the name that is free
	const another = [...alone, entry('bob/Rain', 'Rain', { since: '2026-04-01' })];
	assert.deepEqual(foldersOf(another, versions), { 'anna/Rain': 'Rain by anna', 'bob/Rain': 'Rain' });

	// the same again: the same
	assert.deepEqual(foldersOf(first, remember(first)), { 'tomoko/Rain': 'Rain', 'anna/Rain': 'Rain by anna' });

	// a shader that is renamed follows its name
	const renamed = [entry('tomoko/Rain', 'Drizzle', { since: '2026-01-01' }), entry('anna/Rain', 'Rain', { since: '2026-02-01' })];
	assert.deepEqual(foldersOf(renamed, versions), { 'tomoko/Rain': 'Drizzle', 'anna/Rain': 'Rain by anna' });

	// ... and one that comes back to a name that is taken is the later one
	const back = [entry('tomoko/Rain', 'Rain', { since: '2026-01-01' }), entry('anna/Rain', 'Rain', { since: '2026-02-01' })];
	assert.deepEqual(foldersOf(back, remember(renamed.map(one => ({ ...one, folder: one.name })))), { 'tomoko/Rain': 'Rain', 'anna/Rain': 'Rain by anna' });

	// one that changes its heading is a stranger in the new subject: an older one there keeps the name
	const moved = [entry('tomoko/Rain', 'Rain', { since: '2026-01-01', subject: '3d' }), entry('bob/Rain', 'Rain', { since: '2026-01-05', subject: 'patterns' }), entry('anna/Rain', 'Rain', { since: '2026-02-01', subject: 'patterns' })];
	assert.deepEqual(foldersOf(moved, versions), { 'tomoko/Rain': 'Rain', 'bob/Rain': 'Rain', 'anna/Rain': 'Rain by anna' });
	const into = [entry('tomoko/Rain', 'Rain', { since: '2026-01-01', subject: 'patterns' }), entry('anna/Rain', 'Rain', { since: '2026-02-01', subject: 'patterns' })];
	assert.deepEqual(foldersOf(into, remember([entry('tomoko/Rain', 'Rain', { folder: 'Rain by tomoko', subject: '3d' })])), { 'tomoko/Rain': 'Rain by tomoko', 'anna/Rain': 'Rain' }, 'what it had is still one of its names, and free');
});

/** A site of `count` shaders over the subjects (and none), written by the writer of the build. */
function written(count: number): string {
	const dir = tmp('community-subjects-');
	const choices = [...SUBJECTS, null];
	const entries = Array.from({ length: count }, (_, i) => entry(`a${i % 40}/S${i}`, `Shader ${count - i}`, { subject: choices[i % choices.length] ?? null, since: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}` }));
	assignFolders(entries, emptyVersions());
	writeLists(new Site(dir, new Previous(null)), { entries, picks: [], groups: GROUPS, moved: {}, authors: [], add: null, report: null });
	return dir;
}

const pageOf = (dir: string, key: string, page = 1): ListPage => read<ListPage>(path.join(dir, `lists/${key}-${page}.json`));

for (const count of [0, 1, 50, 51, 5000]) {
	test(`${count} shaders: the three orders for all and for each subject, 50 to a page`, () => {
		const dir = written(count);
		const index = read<Index>(path.join(dir, 'index.json'));
		assert.deepEqual(Object.keys(index.subjects), [...SUBJECTS], 'in the order of the app');
		const inSubject = (subject: Subject | null): number => Array.from({ length: count }, (_, i) => [...SUBJECTS, null][i % 7]).filter(one => one === subject).length;
		for (const subject of SUBJECTS) {
			assert.equal(index.subjects[subject], inSubject(subject), subject);
			for (const order of ['new', 'popular', 'name']) {
				const first = pageOf(dir, `in-${subject}-${order}`);
				assert.equal(first.total, inSubject(subject), `${subject} ${order}`);
				assert.equal(first.pages, Math.max(1, Math.ceil(first.total / PAGE)), 'an empty subject has its first page');
				assert.equal(first.shaders.length, Math.min(PAGE, first.total));
				assert.ok(first.shaders.every(shader => shader.subject === subject));
			}
		}
		for (const order of ['new', 'popular', 'name']) {
			const pages = Math.ceil(count / PAGE);
			assert.equal(fs.existsSync(path.join(dir, `lists/${order}-1.json`)), count > 0, `${order} of nothing is no file, as before`);
			if (!pages) continue;
			const all: Entry[] = [];
			for (let page = 1; page <= pages; page++) all.push(...pageOf(dir, order, page).shaders);
			assert.equal(all.length, count);
			assert.equal(new Set(all.map(shader => shader.id)).size, count);
			assert.equal(fs.existsSync(path.join(dir, `lists/${order}-${pages + 1}.json`)), false);
		}
		if (count > 1) {
			const names = pageOf(dir, 'name').shaders.map(shader => shader.folder.toLowerCase());
			assert.deepEqual(names, names.toSorted(), 'by name, whatever the case');
		}
	});
}

test('search.json says subject, folder and groups', () => {
	const dir = tmp('community-search-');
	const entries = [entry('a/Rain', 'Rain', { subject: 'wallpapers', groups: ['touch', 'wallpaper'] }), entry('b/Dew', 'Dew', { subject: null })];
	assignFolders(entries, emptyVersions());
	writeLists(new Site(dir, new Previous(null)), { entries, picks: [], groups: GROUPS, moved: {}, authors: [], add: null, report: null });
	const search = read<SearchFile>(path.join(dir, 'search.json'));
	assert.deepEqual(search.fields.slice(5), ['subject', 'folder', 'groups', 'tags']);
	assert.deepEqual(search.shaders, [['a/Rain', 'Rain', '', 'a', 's', 'wallpapers', 'Rain', ['touch', 'wallpaper'], []], ['b/Dew', 'Dew', '', 'b', 's', null, 'Dew', [], []]]);
});

test('all.json holds the whole list, newest first, with what it takes to fetch a shader', () => {
	const dir = tmp('community-all-');
	const entries = [entry('a/Rain', 'Rain', { subject: 'wallpapers', since: '2026-12-01', talk: 'https://talk.test/1', entry: 'Wallpapers/Rain/main.frag' }), entry('b/Dew', 'Dew', { subject: null, since: '2026-12-02', likes: 3 })];
	assignFolders(entries, emptyVersions());
	writeLists(new Site(dir, new Previous(null)), { entries, picks: [], groups: GROUPS, moved: {}, authors: [], add: null, report: null });
	const all = read<AllFile>(path.join(dir, 'all.json'));
	const rows = all.shaders.map(row => Object.fromEntries(all.fields.map((field, i) => [field, row[i]])));
	assert.deepEqual(rows.map(row => row.id), pageOf(dir, 'new').shaders.map(shader => shader.id));
	for (const row of rows) {
		const { id, name, line, author, subject, folder, picture, zip, likes, since, changed, licence, repository, commit, talk, entry: runs } = present(entries.find(one => one.id === row.id));
		assert.deepEqual(row, { id, name, line, author, subject, folder, picture, zip: zip.url, bytes: zip.bytes, sha256: zip.sha256, likes, since, changed, licence, repository, commit, was: [], talk, entry: runs, tags: [] });
	}
});

test('every entry says the old ids that lead to it, in all.json and in every list', () => {
	const dir = tmp('community-was-');
	const entries = [entry('a/Drizzle', 'Drizzle'), entry('a/Sun', 'Sun')];
	assignFolders(entries, emptyVersions());
	writeLists(new Site(dir, new Previous(null)), { entries, picks: [{ heading: 'Picked', ids: ['a/Drizzle'] }], groups: GROUPS, moved: { 'a/Rain': 'a/Drizzle', 'a/Mist': 'a/Drizzle' }, authors: ['a'], add: null, report: null });
	const all = read<AllFile>(path.join(dir, 'all.json'));
	const was = all.fields.indexOf('was');
	assert.deepEqual(Object.fromEntries(all.shaders.map(row => [row[0], row[was]])), { 'a/Drizzle': ['a/Mist', 'a/Rain'], 'a/Sun': [] });
	for (const key of ['new', 'popular', 'name', 'by-a', 'in-patterns-new']) {
		assert.deepEqual(Object.fromEntries(pageOf(dir, key).shaders.map(shader => [shader.id, shader.was])), { 'a/Drizzle': ['a/Mist', 'a/Rain'], 'a/Sun': [] }, key);
	}
	assert.deepEqual(read<Index>(path.join(dir, 'index.json')).picks[0]?.shaders[0]?.was, ['a/Mist', 'a/Rain']);
	assert.deepEqual(read(path.join(dir, 'moved-ids.json')), { version: 1, moved: { 'a/Mist': 'a/Drizzle', 'a/Rain': 'a/Drizzle' } }, 'it stays for the pages');
});
