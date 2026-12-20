// The moments a shader is drawn at by the build: the same ones every time, with a finger that follows a script.
import type { Finger, Moment, Point } from '../../gallery/engine/engine.ts';
import type { Script, Stroke } from '../drawing.ts';

const NOON = 12 * 3600;

/** The moment `time` seconds after the beginning. */
export function momentAt(time: number, script: Script | null): Moment {
	const strokes = script?.touches ?? [];
	const fingers = strokes.filter(({ from, to }) => time >= from && time < to).map(stroke => fingerOf(stroke, time));
	const lifted = strokes.findLast(({ to }) => time >= to);
	return {
		time,
		fingers,
		lastFinger: fingers[0] ?? (lifted ? fingerOf(lifted, lifted.to) : null),
		clock: { year: 2026, month: 5, day: 21, seconds: NOON + time },
	};
}

/** Where the finger of a stroke is, from its first to its last second. */
function fingerOf({ from, to, path }: Stroke, time: number): Finger {
	const [start] = path;
	const end = path.at(-1);
	if (!start || !end) throw new Error('a stroke has at least one point');
	const along = (time - from) / (to - from) * (path.length - 1);
	const before = path[Math.floor(along)];
	const after = path[Math.floor(along) + 1];
	return { at: before && after ? between(before, after, along - Math.floor(along)) : end, start };
}

const between = ([x, y]: Point, [toX, toY]: Point, share: number): Point => [x + share * (toX - x), y + share * (toY - y)];
