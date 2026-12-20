/// <reference lib="dom" />
// What the page's source of motion makes of the events of a phone: events in, readings of Android's sensors out. No
// browser and no clock: the values depend on what the phone says and on nothing between.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldOf, gravityOf, matrixOf, vectorOf, type Vector } from '../gallery/rotation.ts';
import { GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR } from '../gallery/sensors.ts';
import { open } from '../gallery/sources/motion.ts';

type Angles = [alpha: number | null, beta: number | null, gamma: number | null];
const ALL: ReadonlySet<number> = new Set([GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR]);

/** To the precision of the float that a reading is. */
const near = (actual: readonly number[] | undefined, expected: readonly number[], message = ''): void => {
	assert.ok(actual, `${message}: nothing`);
	assert.equal(actual.length, expected.length, message);
	for (const [i, value] of expected.entries()) assert.ok(Math.abs((actual[i] ?? NaN) - value) < 1e-5, `${message} [${i}]: ${actual.join(', ')} is not ${expected.join(', ')}`);
};

interface Options {
	/** WebKit on an iPhone: a compass heading in the orientation event, no absolute event. */
	ios?: boolean;
	/** Chrome's absolute orientation event is there (not on an iPhone). */
	absolute?: boolean;
	/** The sensors the shader reads. */
	wanted?: ReadonlySet<number>;
}

/** A page's window with the listeners of its sources; `fire` says what the phone says. */
function phone({ ios = false, absolute = !ios, wanted = ALL }: Options = {}) {
	const listeners = new Map<string, Set<(event: never) => void>>();
	const g = globalThis as Record<string, unknown>;
	g.window = globalThis;
	class Event {}
	if (ios) Object.defineProperty(Event.prototype, 'webkitCompassHeading', { get: () => null });
	g.DeviceOrientationEvent = Event;
	if (absolute) g.ondeviceorientationabsolute = null;
	else delete g.ondeviceorientationabsolute;
	g.addEventListener = (type: string, listener: (event: never) => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
	g.removeEventListener = (type: string, listener: (event: never) => void) => listeners.get(type)?.delete(listener);
	const said = new Map<number, number[]>();
	const felt: { values: number[]; isGravity: boolean }[] = [];
	let stamp = 1000;
	const source = open({
		sensed: (type, values) => void said.set(type, [...values]),
		felt: (values, _, isGravity) => void felt.push({ values: [...values], isGravity }),
	}, wanted);
	const fire = (type: string, event: object): void => { for (const listener of [...listeners.get(type) ?? []]) listener(event as never); };
	return {
		/** The newest reading of each sensor. */
		said,
		/** The readings of the accelerometer alone. */
		felt,
		listening: (type: string) => listeners.get(type)?.size ?? 0,
		lies: (...[alpha, beta, gamma]: Angles) => fire('deviceorientation', { alpha, beta, gamma }),
		north: (...[alpha, beta, gamma]: Angles) => fire('deviceorientationabsolute', { alpha, beta, gamma }),
		/** WebKit: the one event, with the heading of the top of the phone from north, clockwise. */
		compass: (heading: number, ...[alpha, beta, gamma]: Angles) => fire('deviceorientation', { alpha, beta, gamma, webkitCompassHeading: heading }),
		moves: (total: Vector | null, user: Vector | null, rate: Vector | null) => fire('devicemotion', {
			accelerationIncludingGravity: total && { x: total[0], y: total[1], z: total[2] },
			acceleration: user && { x: user[0], y: user[1], z: user[2] },
			rotationRate: rate && { alpha: rate[0], beta: rate[1], gamma: rate[2] },
			// The motion event's own time stamp, in ms: 16 ms a reading.
			timeStamp: stamp += 16,
		}),
		close: () => source.close(),
	};
}

const POSITIONS: [name: string, angles: [number, number, number]][] = [
	['flat on the table', [0, 0, 0]],
	['upright, facing the north', [0, 85, 0]],
	['on its left side', [0, 5, -80]],
	['on its right side', [30, 10, 80]],
	['upside down', [0, 180, 0]],
	['flat, the top to the east', [270, 0, 0]],
	['held at an angle, turned to the west', [90, 40, -25]],
];

test('gravity from how the phone lies is what its accelerometer would feel, in the axes of the phone', () => {
	for (const [name, angles] of POSITIONS) {
		const page = phone();
		const gravity = gravityOf(matrixOf(...angles));
		page.lies(...angles);
		near(page.said.get(GRAVITY), gravity, name);
		// What the motion event says of the same moment, where there is no orientation event: the same numbers.
		const bare = phone();
		bare.moves(gravity, [0, 0, 0], null);
		near(bare.said.get(GRAVITY), gravity, `${name}: the motion event`);
	}
});

test('the rates of turn are Android\'s: radians a second about x, y and z', () => {
	const page = phone();
	page.moves(null, null, [90, 45, -180]);
	near(page.said.get(GYROSCOPE), [Math.PI / 2, Math.PI / 4, -Math.PI]);
});

test('once the orientation event has spoken the motion event says nothing of gravity', () => {
	const page = phone();
	page.lies(null, null, null);
	page.moves([1, 2, 12], [1, 2, 3], null);
	near(page.said.get(GRAVITY), [0, 0, 9], 'no angles: the felt acceleration less the user\'s');
	page.lies(0, 0, 0);
	page.moves([1, 2, 12], [1, 2, 3], null);
	near(page.said.get(GRAVITY), [0, 0, 9.80665], 'of how it lies');
	near(page.said.get(LINEAR_ACCELERATION), [1, 2, 3]);
});

test('a phone with an accelerometer alone: the app parts what it feels', () => {
	const page = phone();
	page.moves([1, 2, 9], null, null);
	page.lies(0, 0, 0);
	page.moves([1, 2, 9], null, null);
	assert.deepEqual(page.felt, [{ values: [1, 2, 9], isGravity: true }, { values: [1, 2, 9], isGravity: false }]);
});

test('an iPhone: the motion event has the opposite sign; how it lies has none', () => {
	const page = phone({ ios: true });
	// Pushed to the right with 2 m/s² while it lies flat, face up: Android says total (2, 0, 9.8) and user (2, 0, 0);
	// WebKit (CoreMotion's numbers as they are) says the opposite of both.
	page.moves([-2, 0, -9.8], [-2, 0, 0], null);
	near(page.said.get(LINEAR_ACCELERATION), [2, 0, 0]);
	near(page.said.get(GRAVITY), [0, 0, 9.8], 'from the motion event');
	page.lies(0, 0, 0);
	near(page.said.get(GRAVITY), [0, 0, 9.80665], 'from how it lies');
	page.moves([0, 0, -9.8], null, null);
	near(page.felt[0]?.values, [0, 0, 9.8], 'the accelerometer alone');
});

test('one rotation vector knows no north, the other one and the magnetic field do', () => {
	const page = phone();
	page.lies(10, 30, 5);
	page.north(250, 30, 5);
	near(page.said.get(GAME_ROTATION_VECTOR), vectorOf(matrixOf(10, 30, 5)), 'the plain event');
	near(page.said.get(ROTATION_VECTOR), vectorOf(matrixOf(250, 30, 5)), 'the absolute event');
	near(page.said.get(MAGNETIC_FIELD), fieldOf(matrixOf(250, 30, 5)));
	// The plain event gives nothing: both are of the absolute one.
	const without = phone();
	without.lies(null, null, null);
	without.north(250, 30, 5);
	near(without.said.get(GAME_ROTATION_VECTOR), vectorOf(matrixOf(250, 30, 5)));
	near(without.said.get(GRAVITY), gravityOf(matrixOf(250, 30, 5)));
	// An iPhone: one event; the heading says where north is.
	const ios = phone({ ios: true });
	ios.compass(90, 10, 30, 5);
	near(ios.said.get(GAME_ROTATION_VECTOR), vectorOf(matrixOf(10, 30, 5)), 'of alpha');
	near(ios.said.get(ROTATION_VECTOR), vectorOf(matrixOf(270, 30, 5)), 'of the heading');
});

test('only what the shader reads is told', () => {
	const page = phone({ wanted: new Set([GRAVITY]) });
	page.lies(10, 30, 5);
	page.north(250, 30, 5);
	page.moves([1, 2, 12], [1, 2, 3], [1, 2, 3]);
	assert.deepEqual([...page.said.keys()], [GRAVITY]);
});

test('a source listens only while it is open', () => {
	const page = phone();
	assert.deepEqual(['devicemotion', 'deviceorientation', 'deviceorientationabsolute'].map(page.listening), [1, 1, 1]);
	page.close();
	assert.deepEqual(['devicemotion', 'deviceorientation', 'deviceorientationabsolute'].map(page.listening), [0, 0, 0]);
});
