// What reaches the ears (gallery/speaker.ts): no step anywhere, whatever comes too late. The test is the browser's thread
// for audio, so nothing waits for a time.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Order, Told } from '../gallery/speaker.ts';

const RATE = 48_000;
const BLOCK = 256;
/** 250 Hz of 0.25 do not change more than this from sample to sample, a fade over it included. */
const STEEPEST = 0.0088;

interface Speaker {
	port: { onmessage(event: { data: Order }): void };
	process(inputs: [], outputs: Float32Array[][]): boolean;
}

let make: new () => Speaker;
const said: Told[] = [];
Object.assign(globalThis, {
	sampleRate: RATE,
	currentTime: 0,
	AudioWorkletProcessor: class { port = { postMessage: (told: Told) => { said.push(told); } }; },
	registerProcessor: (_: string, processor: new () => Speaker) => { make = processor; },
});
await import('../gallery/speaker.ts');

function speaker() {
	const it = new make();
	const heard: number[] = [];
	return {
		heard,
		order: (data: Order) => it.port.onmessage({ data }),
		blocks(from: number, count: number) {
			for (let first = from; first < from + count * BLOCK; first += BLOCK) {
				this.order({ first, pairs: Float32Array.from({ length: 2 * BLOCK }, (_, i) => (i % 2 ? -0.25 : 0.25) * Math.sin(2 * Math.PI * 250 * (first + (i >> 1)) / RATE)) });
			}
		},
		play(blocks: number): Told {
			for (let i = 0; i < 2 * blocks; i++) {
				const output = [new Float32Array(BLOCK / 2), new Float32Array(BLOCK / 2)];
				it.process([], [output]);
				output[0]!.forEach((left, at) => assert.equal(output[1]![at], left === 0 ? output[1]![at] : -left));
				heard.push(...output[0]!);
			}
			return said.at(-1)!;
		},
		steepest: () => heard.reduce((most, value, i) => Math.max(most, Math.abs(value - (heard[i - 1] ?? 0))), 0),
	};
}

test('it fades in over 512 samples, then plays what it was given, and says where it is', () => {
	const it = speaker();
	it.order({ isOn: true });
	it.blocks(1024, 6);
	const told = it.play(5);
	assert.equal(told.next, 1024 + 5 * BLOCK);
	assert.equal(told.gaps, 0);
	const wave = (n: number) => 0.25 * Math.sin(2 * Math.PI * 250 * (1024 + n) / RATE);
	it.heard.forEach((value, n) => assert.ok(Math.abs(value - wave(n) * Math.min(1, (n + 1) / 512)) < 1e-6, `at ${n}`));
});

test('a block that is late is one gap without a step, and so is what comes after it', () => {
	const it = speaker();
	it.order({ isOn: true });
	it.blocks(0, 4);
	assert.equal(it.play(8).gaps, 1);
	it.blocks(4 * BLOCK, 4);
	assert.equal(it.play(3).gaps, 1);
	assert.ok(it.heard.slice(4 * BLOCK + BLOCK, 8 * BLOCK).every(value => value === 0));
	assert.ok(it.steepest() <= STEEPEST, String(it.steepest()));
});

test('silenced, begun anew and heard again: no step, no gap, and nothing of before', () => {
	const it = speaker();
	it.order({ isOn: true });
	it.blocks(0, 20);
	it.play(3);
	it.order({ restarts: 1 });
	it.blocks(0, 20);
	assert.deepEqual([it.play(3)].map(({ next, restarts }) => [next, restarts]), [[3 * BLOCK, 1]]);
	it.order({ isOn: false });
	const told = it.play(4);
	assert.equal(told.isSilent, true);
	assert.equal(told.gaps, 0);
	assert.ok(it.heard.slice(-BLOCK).every(value => value === 0));
	it.order({ restarts: 2 });
	it.order({ isOn: true });
	it.blocks(512, 4);
	assert.equal(it.play(2).next, 1024);
	assert.ok(it.steepest() <= STEEPEST, String(it.steepest()));
});
