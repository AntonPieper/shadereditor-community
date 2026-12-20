'use strict';
// The likes and comments, read from a file or an address (build/talk.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { readTalk, take } = require('../build/talk');
const { world, tmp, MIT, good, readme, skip, read, bench } = require('./helpers');

const file = text => { const f = path.join(tmp('community-talk-'), 'talk.json'); fs.writeFileSync(f, typeof text === 'string' ? text : JSON.stringify(text)); return f; };
const said = (likes, comments, n = 1) => ({ issue: n, talk: `https://talk.test/${n}`, likes, dislikes: 1, comments });
const list = items => readme([['All', items.map(([n, p]) => [n, p, 'A sentence'])]]);

test('only what is valid is taken; every other shader keeps what it has', () => {
	const had = { likes: 2, dislikes: 0, comments: 1, talk: 'https://talk.test/old', since: 's' };
	const bad = [undefined, null, 5, {}, { ...said(1, 1), likes: -1 }, { ...said(1, 1), likes: '3' }, { ...said(1, 1), comments: 1.5 }, { ...said(1, 1), dislikes: 1e400 },
		{ ...said(1, 1), talk: 'javascript:alert(1)' }, { ...said(1, 1), talk: 'http://talk.test/1' }, { ...said(1, 1), talk: null }, { ...said(1, 1), talk: 'https://a:b@talk.test/1' }];
	for (const t of bad) { const r = { 'a/X': { ...had } }; take(r, { 'a/X': t }); assert.deepEqual(r['a/X'], had, JSON.stringify(t)); }
	const r = { 'a/X': { ...had } };
	take(r, { 'a/X': said(0, 0), 'b/Unknown': said(9, 9) });
	assert.deepEqual(r, { 'a/X': { likes: 0, dislikes: 1, comments: 0, talk: 'https://talk.test/1', since: 's' } });
});

test('a file that is none is an error, not an empty one', async () => {
	for (const f of ['/nonexistent', file(''), file('<html>'), file('null'), file('[]'), file({ version: 2, shaders: {} }), file({ version: 1 })]) await assert.rejects(readTalk(f));
	assert.deepEqual(await readTalk(file({ version: 1, shaders: {} })), {});
});

test('a build takes the counts, keeps them without the file, and a renamed shader keeps them until the file knows it', { skip }, async () => {
	const w = world();
	w.commit('t/s', { LICENSE: MIT, 'README.md': list([['Good', 'Good.frag'], ['Rain', 'Rain.frag']]), 'Good.frag': good(1), 'Rain.frag': good(2) });
	const b = bench([['tt', 'https://git.test/t/s']]);
	const counts = (r, id) => { const { likes, dislikes, comments, talk } = r.entries.find(e => e.id === id); return [likes, dislikes, comments, talk]; };
	const first = await b.run({ talk: file({ version: 1, shaders: { 'tt/Rain': said(3, 2) } }) });
	assert.deepEqual(counts(first, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);
	assert.deepEqual(counts(first, 'tt/Good'), [0, 0, 0, null]);
	assert.equal(read(path.join(first.out, 'lists/popular-1.json')).shaders[0].id, 'tt/Rain');
	const none = await b.run();
	assert.equal(none.drawn, 0); assert.deepEqual(counts(none, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);
	const broken = await b.run({ talk: '/nonexistent' });
	assert.deepEqual(counts(broken, 'tt/Rain'), [3, 1, 2, 'https://talk.test/1']);
	assert.ok(broken.log.some(l => /likes and comments could not be read/.test(l)));
	w.commit('t/s', { 'README.md': list([['Good', 'Good.frag'], ['Drizzle', 'Drizzle.frag']]) });
	w.rename('t/s', 'Rain.frag', 'Drizzle.frag');
	const renamed = await b.run({ talk: file({ version: 1, shaders: { 'tt/Rain': said(4, 2) } }) });
	assert.deepEqual(counts(renamed, 'tt/Drizzle'), [3, 1, 2, 'https://talk.test/1']);
	const known = await b.run({ talk: file({ version: 1, shaders: { 'tt/Drizzle': said(5, 2) } }) });
	assert.equal(known.drawn, 0, 'a new count draws nothing'); assert.deepEqual(counts(known, 'tt/Drizzle'), [5, 1, 2, 'https://talk.test/1']);
});
