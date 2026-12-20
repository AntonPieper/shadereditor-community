// What a picture is in numbers, and how often a shader flashes. Pixels are RGBA, 8 bits each.
import type { FrameStats } from '../drawing.ts';

/** The brightness of every pixel of a frame: its relative luminance (WCAG), 0..1. */
export type Luminance = Float32Array;

/** A channel's value, 0..255, as light. */
const LINEAR = Float32Array.from({ length: 256 }, (_, value) => {
	const channel = value / 255;
	return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
});

/** The typed arrays here are only read at indices they have. */
const at = (values: ArrayLike<number>, index: number): number => values[index] ?? 0;

/** The numbers of a frame, and its luminance for the flashes. */
export function measure(pixels: Uint8Array): { stats: FrameStats; luminance: Luminance } {
	const count = pixels.length / 4;
	const luminance = new Float32Array(count);
	const red = new Spread();
	const green = new Spread();
	const blue = new Spread();
	let sum = 0;
	let squares = 0;
	for (let i = 0; i < count; i++) {
		const r = at(pixels, i * 4);
		const g = at(pixels, i * 4 + 1);
		const b = at(pixels, i * 4 + 2);
		red.add(r);
		green.add(g);
		blue.add(b);
		const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
		sum += brightness;
		squares += brightness * brightness;
		luminance[i] = 0.2126 * at(LINEAR, r) + 0.7152 * at(LINEAR, g) + 0.0722 * at(LINEAR, b);
	}
	const mean = sum / count;
	const range = Math.max(red.range, green.range, blue.range);
	const deviation = Math.sqrt(Math.max(0, squares / count - mean * mean));
	return { stats: [range, mean, deviation, red.sum / count, green.sum / count, blue.sum / count], luminance };
}

/** The values of one channel. */
class Spread {
	sum = 0;
	private lowest = 255;
	private highest = 0;

	add(value: number): void {
		this.sum += value;
		if (value < this.lowest) this.lowest = value;
		if (value > this.highest) this.highest = value;
	}

	get range(): number {
		return this.highest - this.lowest;
	}
}

// Flashing, after WCAG 2.x (general flash): a change of relative luminance of at least 0.1 where the darker
// state is below 0.8 is a change; a pair of opposite changes is a flash; more than three flashes in any one
// second, over at least a quarter of the picture, is too many. Each pixel is followed for its swings
// (a swing counts when it has gone 0.1 from the last extreme); a frame is an "up" or a "down" when a quarter of
// the pixels swung that way within the last tenth of a second; the changes of direction are counted.
const CHANGE = 0.1;
const DARK = 0.8;

const UP = 1;
const DOWN = -1;
const NEITHER = 0;

/** How many changes there are in the busiest second; flashes are half of it. `rate`: frames a second. */
export function busiestSecond(frames: Luminance[], rate: number): number {
	const { ups, downs } = countSwings(frames);
	const quarter = (frames[0]?.length ?? 0) / 4;
	const changes = changesOfDirection(ups, downs, quarter, Math.max(1, Math.round(rate / 10)));
	let most = 0;
	let first = 0;
	for (const [last, frame] of changes.entries()) {
		while (frame - at(changes, first) >= rate) first++;
		most = Math.max(most, last - first + 1);
	}
	return most;
}

/** How many pixels swung up and how many down, for every frame. */
function countSwings(frames: Luminance[]): { ups: Int32Array; downs: Int32Array } {
	const ups = new Int32Array(frames.length);
	const downs = new Int32Array(frames.length);
	const start = frames[0] ?? new Float32Array();
	/** For every pixel: which way it swung last, and how far it has gone; before its first swing, between which two values it was. */
	const directions = new Int8Array(start.length);
	const extremes = Float32Array.from(start);
	const lowest = Float32Array.from(start);
	const highest = Float32Array.from(start);

	for (const [frame, luminance] of frames.entries()) {
		const swing = (pixel: number, direction: number, value: number) => {
			const counts = direction === UP ? ups : downs;
			counts[frame] = at(counts, frame) + 1;
			directions[pixel] = direction;
			extremes[pixel] = value;
		};
		for (let pixel = 0; pixel < luminance.length; pixel++) {
			const value = at(luminance, pixel);
			const extreme = at(extremes, pixel);
			switch (directions[pixel]) {
				case UP:
					if (value > extreme) extremes[pixel] = value;
					else if (extreme - value >= CHANGE && value < DARK) swing(pixel, DOWN, value);
					break;
				case DOWN:
					if (value < extreme) extremes[pixel] = value;
					else if (value - extreme >= CHANGE && extreme < DARK) swing(pixel, UP, value);
					break;
				default:
					if (value < at(lowest, pixel)) lowest[pixel] = value;
					if (value > at(highest, pixel)) highest[pixel] = value;
					if (value - at(lowest, pixel) >= CHANGE && at(lowest, pixel) < DARK) swing(pixel, UP, value);
					else if (at(highest, pixel) - value >= CHANGE && value < DARK) swing(pixel, DOWN, value);
			}
		}
	}
	return { ups, downs };
}

/** The frames in which the picture turned from up to down or back: enough pixels swung within the last `window` frames. */
function changesOfDirection(ups: Int32Array, downs: Int32Array, enough: number, window: number): number[] {
	const changes: number[] = [];
	let last = NEITHER;
	for (let frame = 0; frame < ups.length; frame++) {
		let up = 0;
		let down = 0;
		for (let recent = Math.max(0, frame - window + 1); recent <= frame; recent++) {
			up += at(ups, recent);
			down += at(downs, recent);
		}
		const isUp = up >= enough && (down < enough || up >= down);
		const direction = isUp ? UP : down >= enough ? DOWN : NEITHER;
		if (direction === NEITHER || direction === last) continue;
		changes.push(frame);
		last = direction;
	}
	return changes;
}
