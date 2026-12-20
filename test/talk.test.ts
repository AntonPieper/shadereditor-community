// The likes and comments, read from a file or an address (build/talk.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { ListPage } from '../format/site.ts';
import { readTalk, takeTalk } from '../build/talk.ts';
import { Bench, entryOf, good, MIT, read, readme, skip, tmp, World, type BenchRun } from './helpers.ts';

/** A file with a text, or with the JSON of anything else. */
function file(content: unknown): string {
	const name = path.join(tmp('community-talk-'), 'talk.json');
	fs.writeFileSync(name, typeof content === 'string' ? content : JSON.stringify(content));
	return name;
}

const said = (likes: number, comments: number) => ({ issue: 1, talk: 'https://talk.test/1', likes, dislikes: 1, comments });

test('only what is valid is taken; every other shader keeps what it has', () => {
	const had = { likes: 2, dislikes: 0, comments: 1, talk: 'https://talk.test/old', since: 's' };
	const bad: unknown[] = [
		undefined, null, 5, {},
		{ ...said(1, 1), likes: -1 },
		{ ...said(1, 1), likes: '3' },
		{ ...said(1, 1), comments: 1.5 },
		{ ...said(1, 1), dislikes: 1e400 },
		{ ...said(1, 1), talk: 'javascript:alert(1)' },
		{ ...said(1, 1), talk: 'http://talk.test/1' },
		{ ...said(1, 1), talk: null },
		{ ...said(1, 1), talk: 'https://a:b@talk.test/1' },
	];
	for (const talk of bad) {
		const records = { 'a/X': { ...had } };
		takeTalk(records, { 'a/X': talk });
		assert.deepEqual(records['a/X'], had, JSON.stringify(talk));
	}
	const records = { 'a/X': { ...had } };
	takeTalk(records, { 'a/X': said(0, 0), 'b/Unknown': said(9, 9) });
	assert.deepEqual(records, { 'a/X': { likes: 0, dislikes: 1, comments: 0, talk: 'https://talk.test/1', since: 's' } });
});

test('a file that is none is an error, not an empty one', async () => {
	const bad = ['/nonexistent', file(''), file('<html>'), file('null'), file('[]'), file({ version: 2, shaders: {} }), file({ version: 1 })];
	for (const name of bad) await assert.rejects(readTalk(name));
	assert.deepEqual(await readTalk(file({ version: 1, shaders: {} })), {});
});

test('a build takes the counts, keeps them without the file, and a renamed shader keeps them until the file knows it', { skip }, async () => {
	const list = (second: string) => readme([['All', [['Good', 'Good.frag', 'A sentence'], [second, `${second}.frag`, 'A sentence']]]]);
	const talkOf = (shaders: Record<string, unknown>) => file({ version: 1, shaders });
	const counts = (run: BenchRun, id: string) => {
		const { likes, dislikes, comments, talk } = entryOf(run, id);
		return [likes, dislikes, comments, talk];
	};
	const world = new World();
	world.commit('t/s', { LICENSE: MIT, 'README.md': list('Rain'), 'Good.frag': good(1), 'Rain.frag': good(2) });
	const bench = new Bench([['tt', 'https://git.test/t/s']]);

	const first = await bench.run({ talk: talkOf({ 'tt/Rain': said(3, 2) }) });
	assert.deepEqual(counts(first, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);
	assert.deepEqual(counts(first, 'tt/Good'), [0, 0, 0, null]);
	assert.equal(read<ListPage>(path.join(first.out, 'lists/popular-1.json')).shaders[0]?.id, 'tt/Rain');

	const none = await bench.run();
	assert.equal(none.drawn, 0);
	assert.deepEqual(counts(none, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);

	const broken = await bench.run({ talk: '/nonexistent' });
	assert.deepEqual(counts(broken, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);
	assert.ok(broken.log.some(line => /likes and comments could not be read/.test(line)));

	world.commit('t/s', { 'README.md': list('Drizzle') });
	world.rename('t/s', 'Rain.frag', 'Drizzle.frag');
	const renamed = await bench.run({ talk: talkOf({ 'tt/Rain': said(4, 2) }) });
	assert.deepEqual(counts(renamed, 'tt/Drizzle'), [3, 1, 2, 'https://talk.test/1']);

	const known = await bench.run({ talk: talkOf({ 'tt/Drizzle': said(5, 2) }) });
	assert.equal(known.drawn, 0, 'a new count draws nothing');
	assert.deepEqual(counts(known, 'tt/Drizzle'), [5, 1, 2, 'https://talk.test/1']);
});
