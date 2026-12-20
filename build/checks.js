'use strict';
// What a shader is held against once its files are known to be sound: it compiles, it draws
// something, it does not flash, it does not take forever; then its pictures. All of it in the page
// (page.html), in Chrome, with the values of a phone at rest and, for a shader that reads a touch, a
// finger that moves twice. The result is a function of the shader's files alone.

/**
 * The version of these checks, written next to every result in versions.json. Change it (and only
 * then) when a shader that was good could now be refused, or a picture, a group or a measure comes out
 * differently, or an entry gets a file it did not have: every author is then drawn again, as many shaders per run as `--at-most` allows.
 */
const CHECKS = 4;

const RATE = 30, SECONDS = 10, SMALL = [72, 160];
const PORTRAIT = [270, 600], SQUARE = [144, 144];
// A finger: down 1-3 s along a curve, and again 5-8 s (in 0..1 of the surface, y up).
const FINGER = { touches: [
	{ from: 1, to: 3, path: [[0.3, 0.2], [0.7, 0.5], [0.4, 0.8]] },
	{ from: 5, to: 8, path: [[0.2, 0.7], [0.8, 0.3]] },
] };
// Moments tried for a flat picture: every frame of the check. (Not every half second: a shader that blinks
// at 5 Hz is black at each of them.)
// Where a picture is taken, in the order tried: the first that is not black or flat.
const PICTURE_AT = [3, 2, 4, 5, 6, 8, 10, 1, 0.5];
const MOST_CHANGES = 6;   // opposite changes of brightness in any second; flashes are pairs of them: three flashes a second

// A finger changes the picture so much (frame for frame, brightness plus spread, 0..2) that it is the touch that draws it.
const TOUCH_DRIVEN = 0.05;
const FLAT = 3;           // channel values that differ by no more than this (of 255) in the whole picture: one colour
const LIVELY = { range: 24, std: 0.015 };   // what a picture shows when it shows something

/** What a shader does that refuses it, found when its pictures are drawn; any other error is not the shader's. */
class Refusal extends Error { }

/** `file:line: message` for the first lines of a compile log of the page, in the lines the author wrote. */
function compileErrors(errors, job) {
	const out = [];
	for (const e of errors) {
		const map = job.lineMaps[e.pass] || [], name = (job.passes.find(p => p.id === e.pass) || {}).name || e.pass;
		for (const l of String(e.log).split('\n')) {
			const m = /^(ERROR|WARNING): (\d+):(\d+):\s*(.*)$/.exec(l);
			if (m && m[1] === 'ERROR') out.push(`${map[+m[3] - 1] || name}: ${m[4]}`);
			else if (!m && l.replace(/\0/g, '').trim()) out.push(`${name}: ${l.replace(/\0/g, '').trim()}`);
		}
	}
	return out;
}

const flat = s => s[0] <= FLAT;
// Every frame is flat, and it is the same colour in all of them (a whole picture that fades or blinks between colours draws something).
const oneColour = stats => stats.every(flat) && [3, 4, 5].every(c => Math.max(...stats.map(s => s[c])) - Math.min(...stats.map(s => s[c])) <= FLAT);
const lively = s => s[0] >= LIVELY.range && s[2] >= LIVELY.std;

/**
 * Draw `job` and say what it does. `usesTouch`: it reads a touch, so it is drawn with a finger and, apart, without.
 * Returns { refused: "sentence" } or { at, rest, changes, measured } where `at` is where its pictures are taken,
 * `restShows` whether it shows something with no finger, `touchDriven` whether a finger changes the picture much, `changes` the busiest second's.
 */
async function inspect(chrome, job, usesTouch) {
	const run = script => chrome.call('check', { job, size: SMALL, rate: RATE, seconds: SECONDS, script, set: {} });
	const withFinger = await run(usesTouch ? FINGER : null);
	if (withFinger.errors) {
		const lines = compileErrors(withFinger.errors, job);
		return { refused: `does not compile: ${lines.slice(0, 3).join('; ')}${lines.length > 3 ? ` (and ${lines.length - 3} more)` : ''}` };
	}
	const at = k => withFinger.stats[Math.round(k * RATE)];
	if (oneColour(withFinger.stats)) {
		const s = withFinger.stats[withFinger.stats.length - 1];
		return { refused: `draws one flat colour (${s[1] < 0.03 ? 'black' : 'a single colour'}) at every moment tried, every frame of its first ${SECONDS} s${usesTouch ? ', also with a finger moving over it' : ''}; if it waits for an input the stand-ins do not give, let it draw something without` };
	}
	let changes = withFinger.changes, rest = null, touchDriven = false;
	if (usesTouch) {
		const bare = await run(null);
		if (bare.errors) return { refused: `does not compile: ${compileErrors(bare.errors, job).slice(0, 3).join('; ')}` };
		rest = bare.stats; changes = Math.max(changes, bare.changes);
		// How much a finger changes the picture, frame for frame: brightness and spread.
		touchDriven = Math.max(...rest.map((s, k) => Math.abs(s[1] - withFinger.stats[k][1]) + Math.abs(s[2] - withFinger.stats[k][2]))) > TOUCH_DRIVEN;
	} else rest = withFinger.stats;
	if (changes > MOST_CHANGES) return { refused: `flashes: its brightness changes back and forth ${(changes / 2).toFixed(1)} times a second over at least a quarter of the picture; at most 3 are allowed` };
	// The picture is taken at the first of these moments that shows something, else where it shows most.
	const mostly = withFinger.stats.map((s, k) => [k, s]).filter(([, s]) => !flat(s)).sort((a, b) => b[1][2] - a[1][2])[0];
	const moment = PICTURE_AT.find(m => lively(at(m))) || (mostly ? mostly[0] / RATE : PICTURE_AT[0]);
	return { at: moment, changes, restShows: !oneColour(rest), touchDriven };
}

/** The pictures of the shader at `at` seconds: [portrait, square] as WebP Buffers. */
async function pictures(chrome, job, at, usesTouch) {
	const r = await chrome.call('pictures', { job, at, rate: RATE, script: usesTouch ? FINGER : null, sizes: [PORTRAIT, SQUARE], set: {} });
	if (r.errors) throw new Refusal('does not compile at the size of its pictures: ' + compileErrors(r.errors, job).join('; '));
	return r.pictures.map(b => Buffer.from(b, 'base64'));
}

module.exports = { CHECKS, Refusal, inspect, pictures, compileErrors, FINGER, RATE, SECONDS };
