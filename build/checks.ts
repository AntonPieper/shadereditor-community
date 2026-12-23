// What a shader is held against once its files are known to be sound: it compiles, it draws
// something, it does not flash, it ends; then its pictures. All of it in the page
// (page/page.ts), in Chrome, with the values of a phone at rest and, for a shader that reads a touch, a
// finger that moves twice. For a shader that is drawn within its budget the result is a function of its files
// alone; how much is seen of a slower one depends on the computer, never whether it is too slow.
import type { Job, Size } from '../format/run.ts';
import type { Chrome } from './chrome.ts';
import type { FrameStats, Script } from './drawing.ts';

/**
 * The version of these checks, written next to every result in versions.json. Change it (and only
 * then) when a shader that was good could now be refused, or a picture, a group or a measure comes out
 * differently, or an entry gets a file it did not have: every author is then drawn again, as many shaders per run as `--at-most` allows.
 */
export const CHECKS = 6;

/** What is drawn for the checks: so many seconds, so many frames a second, so small. */
const SECONDS = 10;
const RATE = 30;
const SMALL: Size = [72, 160];

/** How long one drawing may take, in ms, once the shader is compiled and its first frame drawn: with a finger, without, and the two pictures together. */
const BUDGET = 10_000;

/**
 * The frames that say whether a shader flashes: of steady flashes, any from 3.25 a second on is found in 40 frames
 * (1.3 s) if it is found in 300, whatever its shape and its beginning; 37 are the least. They are drawn whatever the budget.
 */
const ENOUGH_FOR_FLASHES = 40;

const PORTRAIT: Size = [270, 600];
const SQUARE: Size = [144, 144];

/** Down 1-3 s along a curve, and again 5-8 s. */
const FINGER: Script = {
	touches: [
		{ from: 1, to: 3, path: [[0.3, 0.2], [0.7, 0.5], [0.4, 0.8]] },
		{ from: 5, to: 8, path: [[0.2, 0.7], [0.8, 0.3]] },
	],
};

/** With the finger, so many from when it comes down. */
const ENOUGH_WITH_FINGER = RATE + ENOUGH_FOR_FLASHES;

/** The second at which a picture is taken, in the order tried: the first that is not black or flat. */
const PICTURE_AT = [3, 2, 4, 5, 6, 8, 10, 1, 0.5];
const USUAL_PICTURE_AT = 3;

/** Opposite changes of brightness in any second; flashes are pairs of them: three flashes a second. */
const MOST_CHANGES = 6;

/** Channel values that differ by no more than this (of 255) in the whole picture: one colour. */
const FLAT = 3;

/** What a picture shows when it shows something: the spread of a channel, and the deviation of the brightness. */
const LIVELY = { range: 24, deviation: 0.015 };

const isFlat = ([range]: FrameStats): boolean => range <= FLAT;
const isLively = ([range, , deviation]: FrameStats): boolean => range >= LIVELY.range && deviation >= LIVELY.deviation;

/** Every frame is flat, and it is the same colour in all of them. (A whole picture that fades or blinks between colours draws something.) */
function isOneColour(stats: FrameStats[]): boolean {
	if (!stats.every(isFlat)) return false;
	const channels = [stats.map(frame => frame[3]), stats.map(frame => frame[4]), stats.map(frame => frame[5])];
	return channels.every(values => Math.max(...values) - Math.min(...values) <= FLAT);
}

/** A shader that is loaded, as far as drawing it goes. */
export interface Drawable {
	job: Job;
	/** It is drawn with a finger and, apart, without. */
	usesTouch: boolean;
}

/** What the shader does that refuses it; any other error is not the shader's. */
export class Refusal extends Error { }

export interface Inspection {
	/** The second its pictures are taken at. */
	at: number;
	/** It shows something with no finger on it. */
	restShows: boolean;
	/** How many of its first seconds were looked at, when it was too slow for all. */
	onlySeconds?: number;
}

/** Draw a shader and say what it does. Throws a Refusal. */
export async function inspect(chrome: Chrome, { job, usesTouch }: Drawable): Promise<Inspection> {
	const measure = async (script: Script | null) => {
		const result = await chrome.call('check', { job, size: SMALL, rate: RATE, seconds: SECONDS, script, budget: BUDGET, least: script ? ENOUGH_WITH_FINGER : ENOUGH_FOR_FLASHES });
		if (!('refusals' in result)) return result;
		const lines = result.refusals;
		const more = lines.length > 3 ? ` (and ${lines.length - 3} more)` : '';
		throw new Refusal(`does not compile: ${lines.slice(0, 3).join('; ')}${more}`);
	};
	const { stats, changes } = await measure(usesTouch ? FINGER : null);
	const seen = stats.length / RATE;
	if (isOneColour(stats)) {
		const brightness = stats.at(-1)?.[1] ?? 0;
		const colour = brightness < 0.03 ? 'black' : 'a single colour';
		const alsoTouched = usesTouch ? ', also with a finger moving over it' : '';
		throw new Refusal(`draws one flat colour (${colour}) at every moment tried, every frame of its first ${+Math.min(seen, SECONDS).toFixed(1)} s${alsoTouched}; if it waits for an input the stand-ins do not give, let it draw something without`);
	}
	const rest = usesTouch ? await measure(null) : { stats, changes };
	const mostChanges = Math.max(changes, rest.changes);
	if (mostChanges > MOST_CHANGES) {
		throw new Refusal(`flashes: its brightness changes back and forth ${(mostChanges / 2).toFixed(1)} times a second over at least a quarter of the picture; at most 3 are allowed`);
	}
	const least = Math.min(seen, rest.stats.length / RATE);
	return { at: pictureMoment(stats), restShows: !isOneColour(rest.stats), onlySeconds: least < SECONDS ? least : undefined };
}

/** The first of the usual moments that shows something, else the one that shows most. */
function pictureMoment(stats: FrameStats[]): number {
	const lively = PICTURE_AT.find(second => {
		const frame = stats[Math.round(second * RATE)];
		return frame && isLively(frame);
	});
	if (lively !== undefined) return lively;
	let most = -1;
	let moment = USUAL_PICTURE_AT;
	for (const [frame, measured] of stats.entries()) {
		const deviation = measured[2];
		if (isFlat(measured) || deviation <= most) continue;
		most = deviation;
		moment = frame / RATE;
	}
	return moment;
}

/** The pictures of a shader at `at` seconds, as WebP. Throws a Refusal. */
export async function takePictures(chrome: Chrome, { job, usesTouch }: Drawable, at: number): Promise<{ portrait: Buffer; square: Buffer }> {
	const result = await chrome.call('pictures', { job, at, rate: RATE, script: usesTouch ? FINGER : null, budget: BUDGET, sizes: [PORTRAIT, SQUARE] });
	if ('refusals' in result) throw new Refusal(`does not compile at the size of its pictures: ${result.refusals.join('; ')}`);
	const [portrait, square] = result.pictures.map(picture => Buffer.from(picture, 'base64'));
	if (!portrait || !square) throw new Error('the page gave no pictures');
	return { portrait, square };
}
