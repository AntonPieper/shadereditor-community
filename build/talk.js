'use strict';
// The likes and comments: a JSON file that somebody else keeps ({ version: 1, shaders: { id: { talk, likes, dislikes, comments } } },
// the talk.json of shadereditor-community-talk). Plain data: nothing here knows what is behind it.
const fs = require('fs');
const { addressProblem } = require('./authors');

/** The `shaders` of the file at `where`, an https address or a path. Throws when it cannot be read or is something else. */
async function readTalk(where) {
	let text;
	if (/^https:\/\//.test(where)) {
		const r = await fetch(where, { signal: AbortSignal.timeout(60000) });
		if (!r.ok) throw new Error(`the answer is ${r.status}`);
		text = await r.text();
	} else text = fs.readFileSync(where, 'utf8');
	const j = JSON.parse(text);
	if (!j || j.version !== 1 || !j.shaders || typeof j.shaders !== 'object') throw new Error('it is not a file of version 1');
	return j.shaders;
}

const count = n => Number.isSafeInteger(n) && n >= 0;

/** Put what the file says on the records of versions.json. A shader it does not name, or not properly, keeps what it has. */
function take(records, shaders) {
	for (const [id, record] of Object.entries(records)) {
		const t = Object.hasOwn(shaders, id) && shaders[id];
		if (!t || ![t.likes, t.dislikes, t.comments].every(count) || typeof t.talk !== 'string' || addressProblem(t.talk)) continue;
		Object.assign(record, { likes: t.likes, dislikes: t.dislikes, comments: t.comments, talk: t.talk });
	}
}

module.exports = { readTalk, take };
