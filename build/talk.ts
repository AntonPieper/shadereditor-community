// The likes and comments: a JSON file that somebody else keeps (the talk.json of
// shadereditor-community-talk). Plain data: nothing here knows what is behind it.
import fs from 'node:fs';
import type { Standing } from '../format/site.ts';
import { addressProblem } from './authors.ts';

/** What such a file says of a shader, when it is right. */
type Talk = Pick<Standing, 'likes' | 'dislikes' | 'comments'> & { talk: string };

/**
 * What the file at `where`, an https address or a path, says of each shader, by its id. Nothing of it is
 * checked yet but the file's own form: throws when it cannot be read or is something else.
 */
export async function readTalk(where: string): Promise<Record<string, unknown>> {
	const file: unknown = JSON.parse(await readText(where));
	if (!isObject(file) || file.version !== 1 || !isObject(file.shaders)) throw new Error('it is not a file of version 1');
	return file.shaders;
}

async function readText(where: string): Promise<string> {
	if (!where.startsWith('https://')) return fs.readFileSync(where, 'utf8');
	const answer = await fetch(where, { signal: AbortSignal.timeout(60_000) });
	if (!answer.ok) throw new Error(`the answer is ${answer.status}`);
	return answer.text();
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && Number(value) >= 0;

function isTalk(value: unknown): value is Talk {
	if (!isObject(value)) return false;
	const { likes, dislikes, comments, talk } = value;
	return [likes, dislikes, comments].every(isCount) && typeof talk === 'string' && !addressProblem(talk);
}

/** Put what the file says on the records of versions.json. A shader it does not name, or not properly, keeps what it has. */
export function takeTalk(records: Record<string, Partial<Standing>>, shaders: Record<string, unknown>): void {
	for (const [id, record] of Object.entries(records)) {
		const said = Object.hasOwn(shaders, id) ? shaders[id] : null;
		if (!isTalk(said)) continue;
		const { likes, dislikes, comments, talk } = said;
		Object.assign(record, { likes, dislikes, comments, talk });
	}
}
