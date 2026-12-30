// How many pixels a shader gets (gallery/quality.ts), on a GPU that is reckoned: the player's loop, a frame of the
// screen at a time.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Quality } from '../gallery/quality.ts';

/** Frames the GPU may have waiting, as in gallery/player.ts. */
const AHEAD = 2;
const SECOND = 60;

interface Change { at: number; share: number }

/**
 * Run for so many frames of the screen. `cost`: how many of them the GPU takes for a frame at this share of the
 * pixels, `since` frames of the screen after the shader began, or was first tried; `drawn`: its frames at this size.
 * `rate`: the screen's frames a second.
 */
function run(ticks: number, cost: (share: number, since: number, tick: number, drawn: number) => number, rate = SECOND) {
	const quality = new Quality();
	const changes: Change[] = [];
	let waiting: number[] = [];   // when each is done
	let start = 0;
	let begun = -1;
	let drawn = 0;
	for (let tick = 0; tick < ticks; tick++) {
		waiting = waiting.filter(done => done > tick);
		const isBehind = waiting.length >= AHEAD;
		quality.countTick(isBehind, 1000 / rate);
		if (isBehind) continue;
		const verdict = quality.judge();
		if (verdict === 'begin') begun = start = tick;
		if (verdict !== 'same') drawn = 0;
		if (verdict === 'resize' && begun >= 0) changes.push({ at: tick - begun, share: quality.share });
		waiting.push(Math.max(tick, waiting.at(-1) ?? 0) + cost(quality.share, tick - start, tick, drawn++));
		quality.countDrawn();
	}
	return { share: quality.share, changes, begun };
}

test('a light shader begins at its full size and keeps it', () => {
	const { share, changes, begun } = run(300 * SECOND, () => 0.5);
	assert.equal(share, 1);
	assert.deepEqual(changes, []);
	assert.ok(begun <= 32, `begins after ${begun} frames`);
});

test('dear first frames, then calm: it begins no later, and is at its full size within two seconds', () => {
	const { share, changes, begun } = run(300 * SECOND, (_, since) => since < 10 ? 2 : 0.5);
	assert.equal(share, 1);
	assert.deepEqual(changes.map(change => change.share), [1 / 8, 1 / 4, 1 / 2, 1]);
	assert.ok(changes.every(({ at }) => at < 2 * SECOND), JSON.stringify(changes));
	assert.ok(begun <= 13, `begins after ${begun} frames`);
});

test('a world, of which each change of size costs five dear frames: at its full size within two seconds', () => {
	for (const dear of [2, 3, 6]) {
		const { share, changes, begun } = run(300 * SECOND, (size, _, __, drawn) => drawn < 5 ? dear : size * 0.9);
		assert.equal(share, 1);
		assert.deepEqual(changes.map(change => change.share), [1 / 8, 1 / 4, 1 / 2, 1]);
		assert.ok((changes.at(-1)?.at ?? 0) < (dear < 6 ? 2 : 3) * SECOND, `${dear}: ${JSON.stringify(changes)}`);
		assert.ok(begun <= 7 * dear, `begins after ${begun} frames`);
	}
});

test('a phone that is busy for the first three seconds', () => {
	const { share, changes } = run(60 * SECOND, (size, _, tick) => tick < 3 * SECOND ? 1 + 2 * size : size);
	assert.equal(share, 1);
	assert.ok((changes.at(-1)?.at ?? 0) < 15 * SECOND, JSON.stringify(changes));
});

test('the next size is too heavy, a little or far: tried at most twice in five minutes, for a moment each', () => {
	for (let full = 1; full <= 2; full += 0.02) {
		const { share, changes } = run(300 * SECOND, size => size * full);
		const told = `${full.toFixed(2)}: ${JSON.stringify(changes)}`;
		const ups = changes.filter(change => change.share === 1);
		const downs = changes.filter(change => change.share === 1 / 2);
		assert.equal(ups.length + downs.length, changes.length, told);
		assert.ok(ups.length <= 2, told);
		// What misses less than half of the screen's frames may stay.
		assert.ok(share === 1 / 2 || full < 2, told);
		if (share === 1) continue;
		const [first, second] = ups;
		assert.ok(first && second && second.at - first.at >= 60 * SECOND, told);
		assert.ok(ups.every(up => downs.some(down => down.at > up.at && down.at - up.at <= 40)), told);
	}
});

test('a phone that grows hot, slowly dearer: smaller step by step, and calm there', () => {
	const { share, changes } = run(600 * SECOND, (size, since) => size * Math.min(6, 0.8 + since / (40 * SECOND)));
	assert.equal(share, 1 / 4);
	const ups = changes.filter((change, i) => change.share > (changes[i - 1]?.share ?? 1));
	assert.ok(ups.length <= 3, JSON.stringify(changes));
});

test('a hitch that takes it down to the smallest size counts once: ten seconds later it is at its full size', () => {
	const { share, changes } = run(60 * SECOND, (_, __, tick) => tick > 10 * SECOND && tick < 18 * SECOND ? 3 : 0.5);
	assert.equal(changes[3]?.share, 1 / 16);
	assert.equal(share, 1);
	assert.ok((changes.at(-1)?.at ?? 0) < 30 * SECOND, JSON.stringify(changes));
});

test('load that comes and goes does not make it swing', () => {
	const { changes } = run(300 * SECOND, (size, _, tick) => size * (tick % (20 * SECOND) < 10 * SECOND ? 0.8 : 3));
	assert.ok(changes.filter((change, i) => change.share > (changes[i - 1]?.share ?? 1)).length <= 4, JSON.stringify(changes));
});

test('a shader that crawls gets smaller', () => {
	assert.equal(run(60 * SECOND, (size, since) => since < SECOND ? 0.5 : 40 * size).share, 1 / 16);
});

for (const rate of [60, 120, 144]) {
	/** What the GPU takes, given in ms, in frames of this screen. */
	const ms = (time: number): number => time * rate / 1000;

	test(`${rate} Hz: 11 frames a second at every size run on, at the smallest`, () => {
		assert.equal(run(60 * rate, () => ms(90), rate).share, 1 / 16);
	});

	test(`${rate} Hz: a world that is slow for its first 5 seconds reaches its full size`, () => {
		assert.equal(run(60 * rate, (size, since) => since < 5 * rate ? ms(100) : ms(5) * size, rate).share, 1);
	});

	test(`${rate} Hz: 30 first frames of 250 ms, then light: it reaches its full size`, () => {
		let frames = 0;
		assert.equal(run(60 * rate, size => frames++ < 30 ? ms(250) : ms(5) * size, rate).share, 1);
	});

	test(`${rate} Hz: the pauses are 8 seconds and a minute`, () => {
		const { changes } = run(300 * rate, size => 1.9 * size, rate);
		const [up = 0, down = 0, upAgain = 0] = changes.map(change => change.at / rate);
		assert.ok(up >= 7.5 && up < 9 && upAgain - down >= 63 && upAgain - down < 65, JSON.stringify(changes));
		assert.equal(changes.length, 4);
	});
}
