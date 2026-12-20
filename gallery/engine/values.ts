// The values behind the uniforms the app knows by name: time, size, finger, clock, and the phone.
import type { Size } from '../../format/run.ts';
import { cameraFit } from './camera.ts';
import type { Finger, Moment } from './engine.ts';
import { PHONE } from './phone.ts';

/** What the values are worked out from, for one pass in one frame. */
export interface Reading {
	moment: Moment;
	/** A finger is down that was not in the frame before. */
	fingerCameDown: boolean;
	/** How many times the pass was drawn before. */
	frame: number;
	/** Seconds since it was drawn last. */
	timeDelta: number;
	/** Frames a second. */
	rate: number;
	/** The size of the pass's target. */
	target: Size;
	surface: Size;
	/** The period of `ftime`, in seconds. */
	ftimeMax: number;
}

/** The value for a uniform of so many components (4 for a vec4). */
type Value = (reading: Reading, components: number) => number[];

const MOST_POINTERS = 10;

/** A point of the surface in the pixels of the pass. */
const inPixels = ([x, y]: Finger['at'], [width, height]: Size): [number, number] => [x * width, y * height];

function mouse({ moment: { fingers, lastFinger }, fingerCameDown, target }: Reading, components: number): number[] {
	if (!lastFinger) return [0, 0, 0, 0];
	if (components !== 4) return [...lastFinger.at];
	// As on Shadertoy: z is positive while a finger is down, w in the frame in which it came down.
	const [x, y] = inPixels(lastFinger.at, target);
	const [startX, startY] = inPixels(lastFinger.start, target);
	return [x, y, (fingers.length > 0 ? 1 : -1) * startX, (fingerCameDown ? 1 : -1) * startY];
}

const fraction = (value: number): number => value - Math.floor(value);

const VALUES = new Map<string, Value>(Object.entries({
	time: ({ moment }) => [moment.time],
	runtime: ({ moment }) => [moment.time],
	second: ({ moment }) => [Math.floor(moment.time)],
	subsecond: ({ moment }) => [fraction(moment.time)],
	ftime: ({ moment, ftimeMax }) => [(moment.time % ftimeMax) / ftimeMax * 2 - 1],
	frame: ({ frame }) => [frame],
	timeDelta: ({ timeDelta }) => [timeDelta],
	frameRate: ({ moment, rate }) => [moment.frameRate ?? rate],
	date: ({ moment: { clock } }) => [clock.year, clock.month, clock.day, clock.seconds],
	daytime: ({ moment: { clock } }) => {
		const seconds = Math.floor(clock.seconds);
		return [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
	},

	resolution: ({ target }) => [...target],

	touch: ({ moment: { lastFinger }, target }) => lastFinger ? inPixels(lastFinger.at, target) : [0, 0],
	touchStart: ({ moment: { lastFinger }, target }) => lastFinger ? inPixels(lastFinger.start, target) : [0, 0],
	mouse,
	pointerCount: ({ moment }) => [moment.fingers.length],
	// A vec3 for each, in which z says that it is down.
	pointers: ({ moment, target }) => moment.fingers.slice(0, MOST_POINTERS).flatMap(({ at }) => [...inPixels(at, target), 1]),

	cameraOrientation: ({ surface, moment }) => cameraFit(surface, moment.camera).orientation,
	cameraAddent: ({ surface, moment }) => cameraFit(surface, moment.camera).addent,
} satisfies Record<string, Value>));

for (const [name, value] of Object.entries(PHONE)) VALUES.set(name, ({ moment }) => moment.phone?.[name] ?? value);

/** The value of a uniform the app knows; undefined for one that is the shader's own. */
export const valueOf = (name: string, reading: Reading, components: number): number[] | undefined => VALUES.get(name)?.(reading, components);
