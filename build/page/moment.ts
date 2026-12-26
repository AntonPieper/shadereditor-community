// The moments a shader is drawn at by the build: the same ones every time, with a finger that follows a script.
import type { Size } from '../../format/run.ts';
import type { Engine } from '../../gallery/engine.ts';
import { COMES, GOES, place, THERE } from '../../gallery/places.ts';
import type { Script, Stroke } from '../drawing.ts';

type Point = [x: number, y: number];

/** Noon of a summer's day, on the clock on the wall. */
const BEGIN = new Date(2026, 5, 21, 12).getTime();

/** The clocks of a page in which time only passes when it is told to. */
export class Moments {
	/** Seconds since the beginning. */
	time = 0;
	private readonly strokes: Stroke[];
	private wasDown = false;
	// Not 0, which the app has for "no frame yet".
	private start = 1000;

	constructor(script: Script | null) {
		this.strokes = script?.touches ?? [];
	}

	now = (): number => this.start + this.time * 1000;
	wallClock = (): number => BEGIN + this.time * 1000;

	/** Back to the beginning. The engine's clock only goes on: it knows when its next frame was due. */
	begin(): void {
		this.start += this.time * 1000 + 1000;
		this.time = 0;
		this.wasDown = false;
	}

	/** Go to a moment, and tell the engine where the finger is then. */
	go(time: number, engine: Engine, [width, height]: Size): void {
		this.time = time;
		const tell = (action: number, [x, y]: Point): void => {
			const at: Point = [x * width, (1 - y) * height];
			const does = action === DOWN ? COMES : action === UP ? GOES : THERE;
			engine.touch(action, [...at, 1], place(0, does, this.now(), { x: at[0], y: at[1], pressure: 1 }));
		};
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
