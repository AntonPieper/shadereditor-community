// The moments a shader is drawn at by the build: the same ones every time, with a finger that follows a script.
import type { Size } from '../../format/run.ts';
import type { Engine } from '../../gallery/engine.ts';
import type { Script, Stroke } from '../drawing.ts';

type Point = [x: number, y: number];

/** Noon of a summer's day, on the clock on the wall. */
const BEGIN = new Date(2026, 5, 21, 12).getTime();

/** The clocks of a page in which time only passes when it is told to. */
export class Moments {
	/** Seconds since the beginning. */
	time = 0;
	private strokes: Stroke[];
	private wasDown = false;
	/** The clock of the frames at the beginning, in ms. Not 0, which the app has for "no frame yet". */
	private start = 1000;

	constructor(script: Script | null) {
		this.strokes = script?.touches ?? [];
	}

	/** The beginning again, a minute later on the clock of the frames, which never goes back. */
	restart(script: Script | null, engine: Engine, [, height]: Size): void {
		if (this.strokes.length) {
			// The engine keeps where a finger was last. Before the first touch it has the corner at the bottom left.
			for (const action of [DOWN, UP]) engine.touch(action, [0, height, 1]);
			engine.frame();
		}
		this.strokes = script?.touches ?? [];
		this.wasDown = false;
		this.time = 0;
		this.start += 60_000;
	}

	now = (): number => this.start + this.time * 1000;
	wallClock = (): number => BEGIN + this.time * 1000;

	/** Go to a moment, and tell the engine where the finger is then. */
	go(time: number, engine: Engine, [width, height]: Size): void {
		this.time = time;
		const tell = (action: number, [x, y]: Point): void => engine.touch(action, [x * width, (1 - y) * height, 1]);
		const stroke = this.strokes.find(({ from, to }) => time >= from && time < to);
		if (stroke) {
			if (!this.wasDown) tell(DOWN, pointOf(stroke, stroke.from));
			tell(MOVE, pointOf(stroke, time));
		} else if (this.wasDown) {
			const lifted = this.strokes.findLast(({ to }) => time >= to);
			if (lifted) tell(UP, pointOf(lifted, lifted.to));
		}
		this.wasDown = stroke !== undefined;
	}
}

/** Of Android's MotionEvent. */
const DOWN = 0;
const UP = 1;
const MOVE = 2;

/** Where the finger of a stroke is, from its first to its last second. */
function pointOf({ from, to, path }: Stroke, time: number): Point {
	const end = path.at(-1);
	if (!end) throw new Error('a stroke has at least one point');
	const along = (time - from) / (to - from) * (path.length - 1);
	const before = path[Math.floor(along)];
	const after = path[Math.floor(along) + 1];
	return before && after ? between(before, after, along - Math.floor(along)) : end;
}

const between = ([x, y]: Point, [toX, toY]: Point, share: number): Point => [x + share * (toX - x), y + share * (toY - y)];
