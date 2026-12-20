// What a shader is held against once its files are known to be sound: it compiles, it draws
// something, it does not flash, it does not take forever; then its pictures. All of it in the page
// (page/page.ts), in Chrome, with the values of a phone at rest and, for a shader that reads a touch, a
// finger that moves twice. The result is a function of the shader's files alone.
import type { CompileError, Job, Size } from '../format/run.ts';
import type { Chrome } from './chrome.ts';
import type { FrameStats, Script } from './drawing.ts';
import type { LineMaps } from './project.ts';

/**
 * The version of these checks, written next to every result in versions.json. Change it (and only
 * then) when a shader that was good could now be refused, or a picture, a group or a measure comes out
 * differently, or an entry gets a file it did not have: every author is then drawn again, as many shaders per run as `--at-most` allows.
 */
export const CHECKS = 4;

/** What is drawn for the checks: so many seconds, so many frames a second, so small. */
const SECONDS = 10;
const RATE = 30;
const SMALL: Size = [72, 160];
export const CHECKED_FRAMES = SECONDS * RATE;

const PORTRAIT: Size = [270, 600];
const SQUARE: Size = [144, 144];

/** Down 1-3 s along a curve, and again 5-8 s. */
const FINGER: Script = {
	touches: [
		{ from: 1, to: 3, path: [[0.3, 0.2], [0.7, 0.5], [0.4, 0.8]] },
		{ from: 5, to: 8, path: [[0.2, 0.7], [0.8, 0.3]] },
	],
};

/** The second at which a picture is taken, in the order tried: the first that is not black or flat. */
const PICTURE_AT = [3, 2, 4, 5, 6, 8, 10, 1, 0.5];
const USUAL_PICTURE_AT = 3;

/** Opposite changes of brightness in any second; flashes are pairs of them: three flashes a second. */
const MOST_CHANGES = 6;

/** A finger changes the picture so much (frame for frame, brightness plus spread, 0..2) that it is the touch that draws it. */
const TOUCH_DRIVEN = 0.05;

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

/** `file:line: message` for the lines of a driver's log, in the lines the author wrote. */
function describeErrors(errors: CompileError[], job: Job, lineMaps: LineMaps): string[] {
	const described: string[] = [];
	for (const { pass, log } of errors) {
		const places = lineMaps.get(pass) ?? [];
		const name = job.passes.find(({ id }) => id === pass)?.name ?? pass;
		for (const line of log.split('\n')) {
			const [, level, number, message] = /^(ERROR|WARNING): \d+:(\d+):\s*(.*)$/.exec(line) ?? [];
			const text = line.replace(/\0/g, '').trim();
			// A "}" that is missing at the end is reported one line past the text: it belongs to the last line.
			const index = Number(number) === places.length + 1 ? places.length - 1 : Number(number) - 1;
			if (level === 'ERROR') described.push(`${places[index] ?? name}: ${message}`);
			else if (!level && text) described.push(`${name}: ${text}`);
		}
	}
	return described;
}

/** A shader that is loaded, as far as drawing it goes. */
export interface Drawable {
	job: Job;
	lineMaps: LineMaps;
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
	/** A finger changes the picture much. */
	touchDriven: boolean;
}

/** Draw a shader and say what it does. Throws a Refusal. */
export async function inspect(chrome: Chrome, { job, lineMaps, usesTouch }: Drawable): Promise<Inspection> {
	const measure = async (script: Script | null) => {
		const result = await chrome.call('check', { job, size: SMALL, rate: RATE, seconds: SECONDS, script });
		if (!('errors' in result)) return result;
		const lines = describeErrors(result.errors, job, lineMaps);
		const more = lines.length > 3 ? ` (and ${lines.length - 3} more)` : '';
		throw new Refusal(`does not compile: ${lines.slice(0, 3).join('; ')}${more}`);
	};
	const { stats, changes } = await measure(usesTouch ? FINGER : null);
	if (isOneColour(stats)) {
		const brightness = stats.at(-1)?.[1] ?? 0;
		const colour = brightness < 0.03 ? 'black' : 'a single colour';
		const alsoTouched = usesTouch ? ', also with a finger moving over it' : '';
		throw new Refusal(`draws one flat colour (${colour}) at every moment tried, every frame of its first ${SECONDS} s${alsoTouched}; if it waits for an input the stand-ins do not give, let it draw something without`);
	}
	const rest = usesTouch ? await measure(null) : { stats, changes };
	const mostChanges = Math.max(changes, rest.changes);
	if (mostChanges > MOST_CHANGES) {
		throw new Refusal(`flashes: its brightness changes back and forth ${(mostChanges / 2).toFixed(1)} times a second over at least a quarter of the picture; at most 3 are allowed`);
	}
	return { at: pictureMoment(stats), restShows: !isOneColour(rest.stats), touchDriven: largestDifference(stats, rest.stats) > TOUCH_DRIVEN };
}

/** How far two runs of a shader are apart in the frame where they differ most, in brightness plus spread. */
function largestDifference(one: FrameStats[], other: FrameStats[]): number {
	return Math.max(...one.map(([, mean, deviation], frame) => {
		const [, otherMean, otherDeviation] = other[frame] ?? [0, mean, deviation];
		return Math.abs(otherMean - mean) + Math.abs(otherDeviation - deviation);
	}));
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
export async function takePictures(chrome: Chrome, { job, lineMaps, usesTouch }: Drawable, at: number): Promise<{ portrait: Buffer; square: Buffer }> {
	const result = await chrome.call('pictures', { job, at, rate: RATE, script: usesTouch ? FINGER : null, sizes: [PORTRAIT, SQUARE] });
	if ('errors' in result) throw new Refusal(`does not compile at the size of its pictures: ${describeErrors(result.errors, job, lineMaps).join('; ')}`);
	const [portrait, square] = result.pictures.map(picture => Buffer.from(picture, 'base64'));
	if (!portrait || !square) throw new Error('the page gave no pictures');
	return { portrait, square };
}
