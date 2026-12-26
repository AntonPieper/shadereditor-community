// What a shader has to do once its files are known to be sound: compile, and give its pictures. All of it in the page
// (page/page.ts), in Chrome, with the values of a phone at rest and, for a shader that reads a touch, a finger that
// moves. A shader that gives no picture in time may bring one (own-picture.ts).
import type { Job, Size } from '../format/run.ts';
import type { Chrome } from './chrome.ts';
import type { OwnMime, PicturesRequest, Refused, Script } from './drawing.ts';

/**
 * The version of these checks, written next to every result in versions.json. Change it (and only
 * then) when a shader that was good could now be refused, or a picture, a group or a measure comes out
 * differently, or an entry gets a file it did not have: every author is then drawn again, as many shaders per run as `--at-most` allows.
 */
export const CHECKS = 7;

export const PORTRAIT: Size = [270, 600];
export const SQUARE: Size = [144, 144];

/** The second the pictures are taken at, and the frames a second until then. */
const PICTURE_AT = 3;
const RATE = 30;

/** A picture that is not there so many ms after the first frame is the last frame that is: both fit into the time Chrome has for them (chrome.ts). */
const LATEST = 25_000;

/** Down from the first second until the picture, along a curve. */
const FINGER: Script = {
	touches: [{ from: 1, to: PICTURE_AT, path: [[0.3, 0.2], [0.7, 0.5], [0.4, 0.8]] }],
};

/** What the shader does that refuses it; any other error is not the shader's. */
export class Refusal extends Error { }

/** The answer of the page, unless it refused the shader. */
export function orRefuse<Answer extends object>(answer: Answer | Refused): Answer {
	if (!('refusals' in answer)) return answer;
	const lines = answer.refusals;
	const more = lines.length > 3 ? ` (and ${lines.length - 3} more)` : '';
	throw new Refusal(`does not compile: ${lines.slice(0, 3).join('; ')}${more}`);
}

/** The pictures of a shader, as WebP. Throws a Refusal. */
export async function takePictures(chrome: Chrome, job: Job, usesTouch: boolean): Promise<Pictures> {
	orRefuse(await chrome.call('open', requestFor(job, usesTouch)));
	return both(orRefuse(await chrome.call('pictures')).pictures);
}

export interface Pictures {
	portrait: Buffer;
	square: Buffer;
}

/** The pictures from an author's own, for a shader that the build cannot draw in time: its programs still have to be built. Throws a Refusal; `problem` is what is wrong with the picture. */
export async function standInPictures(chrome: Chrome, job: Job, own: { mime: OwnMime; bytes: Buffer }): Promise<Pictures | { problem: string }> {
	orRefuse(await chrome.call('check', requestFor(job, false)));
	const result = await chrome.call('picture', { mime: own.mime, b64: own.bytes.toString('base64'), sizes: [PORTRAIT, SQUARE] });
	return 'problem' in result ? result : both(result.pictures);
}

function requestFor(job: Job, usesTouch: boolean): PicturesRequest {
	return { job, at: PICTURE_AT, rate: RATE, latest: LATEST, script: usesTouch ? FINGER : null, sizes: [PORTRAIT, SQUARE] };
}

function both(pictures: string[]): Pictures {
	const [portrait, square] = pictures.map(picture => Buffer.from(picture, 'base64'));
	if (!portrait || !square) throw new Error('the page gave no pictures');
	return { portrait, square };
}
