/// <reference lib="dom" />
// What the page's motion and orientation sources make of the events of a phone: events in, uniforms out. No browser and
// no clock (the events carry none): the values depend on what the phone says and on nothing between.
import assert from 'node:assert/strict';
import test from 'node:test';
import { anglesOf, columnsOf, gravityOf, matrixOf, turned, vectorOf, type Vector } from '../gallery/engine/rotation.ts';
import type { Source } from '../gallery/engine/sensing.ts';

const motion = await import('../gallery/engine/sources/motion.ts');
const orientation = await import('../gallery/engine/sources/orientation.ts');

type Angles = [alpha: number | null, beta: number | null, gamma: number | null];
type Values = Record<string, number[]>;
const G = 9.80665;

const near = (actual: readonly number[] | undefined, expected: readonly number[], message = '', tolerance = 1e-9): void => {
	assert.ok(actual, `${message}: nothing`);
	assert.equal(actual.length, expected.length, message);
	for (const [i, value] of expected.entries()) assert.ok(Math.abs((actual[i] ?? NaN) - value) < tolerance, `${message} [${i}]: ${actual.join(', ')} is not ${expected.join(', ')}`);
};

interface Options {
	/** WebKit on an iPhone: a compass heading in the orientation event, no absolute event. */
	ios?: boolean;
	/** The angle of the screen: 0, 90, 180 or 270. */
	screen?: number;
	/** Chrome's absolute orientation event is there (not on an iPhone). */
	absolute?: boolean;
}

/** A page's window with the listeners of its sources; `fire` says what the phone says. */
async function phone({ ios = false, screen = 0, absolute = !ios }: Options = {}) {
	const listeners = new Map<string, Set<(event: never) => void>>();
	const g = globalThis as Record<string, unknown>;
	g.window = globalThis;
	g.screen = { orientation: { angle: screen } };
	class Event {}
	if (ios) Object.defineProperty(Event.prototype, 'webkitCompassHeading', { get: () => null });
	g.DeviceOrientationEvent = Event;
	if (absolute) g.ondeviceorientationabsolute = null;
	else delete g.ondeviceorientationabsolute;
	g.addEventListener = (type: string, listener: (event: never) => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
	g.removeEventListener = (type: string, listener: (event: never) => void) => listeners.get(type)?.delete(listener);
	const values: Values = {};
	let stamp = 1000;
	const sense = { values, video: null, allowed: Promise.resolve(true) };
	const sources: Source[] = [await motion.open(sense), await orientation.open(sense)];
	const fire = (type: string, event: object): void => { for (const listener of [...listeners.get(type) ?? []]) listener(event as never); };
	return {
		values,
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
		close: () => { for (const source of sources) source.close(); },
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

test('gravity from how the phone lies is what its accelerometer would feel, in the axes of the phone', async () => {
	for (const [name, angles] of POSITIONS) {
		const page = await phone();
		const felt = gravityOf(matrixOf(...angles));
		page.lies(...angles);
		near(page.values.gravity, felt, name);
		assert.ok(Math.abs(Math.hypot(...page.values.gravity ?? []) - G) < 1e-9, name);
		// What the motion event says of the same moment, where there is no orientation event: the same numbers.
		const bare = await phone();
		bare.moves(felt, [0, 0, 0], null);
		near(bare.values.gravity, felt, `${name}: the motion event`);
		page.close(); bare.close();
	}
	const flat = await phone();
	flat.lies(0, 0, 0);
	near(flat.values.gravity, [0, 0, G], 'flat on the table: z is up, as the app has it');
});

test('the gyroscope is (1, 1, 1) turned as far as the phone has turned since it began, and by nothing else', async () => {
	const page = await phone();
	page.lies(40, 25, -15);
	near(page.values.gyroscope, [1, 1, 1], 'at the start');
	// About one axis: what the app's sum of turns gives, as for the old way (turned) at a rate over a time.
	for (const [axis, angles] of [[2, [40 + 30, 25, -15]]] as const) {
		const turnedPhone = await phone();
		turnedPhone.lies(0, 0, 0);
		turnedPhone.lies(...angles.map((angle, i) => angle - [40, 25, -15][i]!) as [number, number, number]);
		const rate: Vector = [0, 0, 0];
		rate[axis] = 30 * Math.PI / 180;
		near(turnedPhone.values.gyroscope, turned([1, 1, 1], rate, 1), 'a turn about the up axis of a phone flat on the table', 1e-9);
		turnedPhone.close();
	}
	// Out and back by another way: the start again, to the last digit.
	const around = await phone();
	for (const [alpha, beta, gamma] of [[0, 0, 0], [0, 80, 10], [120, 30, -40], [200, -60, 70], [0, 0, 0]] as const) around.lies(alpha, beta, gamma);
	near(around.values.gyroscope, [1, 1, 1], 'back at the start');
	page.close(); around.close();
});

test('a page that was hidden comes back with how the phone lies, not with the time added up', async () => {
	const page = await phone();
	page.lies(0, 0, 0);
	const before = page.values.gyroscope;
	// Five minutes without events (the phone is held still, and an old way would have added the whole time as one turn):
	// the next event says only how the phone lies.
	page.lies(0.1, 0, 0);
	const after = page.values.gyroscope ?? [];
	assert.ok(Math.hypot(...after.map((value, i) => value - (before?.[i] ?? 0))) < 0.01, `${after.join(', ')} for 0.1 degrees`);
	const moved = await phone();
	moved.lies(10, 20, 30);
	moved.moves(null, null, [0, 0, 0]);
	moved.lies(10, 20, 30);
	near(moved.values.gyroscope, [1, 1, 1], 'the same position, the same value');
	page.close(); moved.close();
});

test('where the orientation event gives nothing, gravity and the gyroscope are what the motion event gives, as before', async () => {
	for (const [name, sign] of [['Android', 1], ['an iPhone', -1]] as const) {
		const page = await phone({ ios: sign < 0 });
		page.lies(null, null, null);
		const total: Vector = [sign * 1, sign * 2, sign * 12];
		const user: Vector = [sign * 1, sign * 2, sign * 3];
		page.moves(total, user, [90, 0, 0]);
		near(page.values.gravity, [0, 0, 9], `${name}: the felt acceleration less the user's`);
		assert.equal(page.values.gyroscope, undefined, `${name}: no rate to turn by in the first reading`);
		assert.equal(page.values.rotationVector, undefined, `${name}: nothing to make it of`);
		page.moves(total, user, [90, 0, 0]);
		near(page.values.gyroscope, turned([1, 1, 1], [Math.PI / 2, 0, 0], 0.016), `${name}: turned by the rate over the time between two readings`);
		page.close();
	}
	// No angles and no motion either: the stand-in stays.
	const bare = await phone();
	bare.lies(null, 3, 4);
	bare.moves(null, null, null);
	assert.deepEqual(bare.values, {});
	bare.close();
});

test('once the orientation event has spoken the motion event gives only linear', async () => {
	const page = await phone();
	page.lies(0, 0, 0);
	page.moves([1, 2, 12], [1, 2, 3], [180, 0, 0]);
	near(page.values.gravity, [0, 0, G], 'gravity from the pose');
	near(page.values.gyroscope, [1, 1, 1], 'gyroscope from the pose');
	near(page.values.linear, [1, 2, 3], 'linear from the motion');
	page.close();
});

test('an iPhone: the motion event has the opposite sign for linear and gravity; the pose has none', async () => {
	const page = await phone({ ios: true });
	// Pushed to the right with 2 m/s² while it lies flat, face up: Android says total (2, 0, 9.8) and user (2, 0, 0);
	// WebKit (CoreMotion's numbers as they are) says the opposite of both.
	page.moves([-2, 0, -9.8], [-2, 0, 0], null);
	near(page.values.linear, [2, 0, 0], 'linear');
	near(page.values.gravity, [0, 0, 9.8], 'gravity, from the motion event');
	page.lies(0, 0, 0);
	near(page.values.gravity, [0, 0, G], 'gravity, from the pose');
	page.close();
	const phoneOfAndroid = await phone();
	phoneOfAndroid.moves([2, 0, 9.8], [2, 0, 0], null);
	near(phoneOfAndroid.values.linear, [2, 0, 0], 'the same push on Android');
	phoneOfAndroid.close();
	// No gyroscope in the phone: WebKit gives the user's acceleration as 0 and no rotation rate, and only the total.
	const noGyro = await phone({ ios: true });
	noGyro.moves([0, 0, -9.8], [0, 0, 0], null);
	noGyro.moves([0, 0, -9.8], [0, 0, 0], null);
	near(noGyro.values.linear, [0, 0, 0]);
	noGyro.close();
});

test('the rotation vector is how the phone lies with no compass; the matrix and the angles are against north', async () => {
	const page = await phone();
	page.lies(10, 30, 5);
	page.north(250, 30, 5);
	near(page.values.rotationVector, vectorOf(matrixOf(10, 30, 5)), 'the plain event');
	near(page.values.orientation, anglesOf(matrixOf(250, 30, 5)), 'the absolute event');
	page.close();
	// The plain event gives nothing: the vector is made from the matrix, as before.
	const without = await phone();
	without.lies(null, null, null);
	without.north(250, 30, 5);
	near(without.values.rotationVector, vectorOf(matrixOf(250, 30, 5)), 'from the matrix');
	without.close();
	// An iPhone: one event; the heading says where north is for the matrix, and the vector goes without it.
	const ios = await phone({ ios: true });
	ios.compass(90, 10, 30, 5);
	near(ios.values.rotationVector, vectorOf(matrixOf(10, 30, 5)), 'the vector of alpha');
	near(ios.values.rotationMatrix, columnsOf(matrixOf(270, 30, 5)), 'the matrix of the heading');
	ios.close();
});

test('a screen turned either way turns the matrix and the angles and nothing else', async () => {
	const reference = await phone();
	reference.lies(10, 30, 5);
	reference.north(250, 30, 5);
	for (const screen of [90, 180, 270]) {
		const page = await phone({ screen });
		page.lies(10, 30, 5);
		page.north(250, 30, 5);
		for (const name of ['gravity', 'gyroscope', 'rotationVector']) near(page.values[name], reference.values[name] ?? [], `${screen}: ${name} is of the phone`);
		assert.notDeepEqual(page.values.rotationMatrix, reference.values.rotationMatrix, `${screen}: the matrix is of the screen`);
		page.close();
	}
	reference.close();
});

test('a source listens only while it is open', async () => {
	const page = await phone();
	assert.deepEqual(['devicemotion', 'deviceorientation', 'deviceorientationabsolute'].map(page.listening), [1, 2, 1]);
	page.close();
	assert.deepEqual(['devicemotion', 'deviceorientation', 'deviceorientationabsolute'].map(page.listening), [0, 0, 0]);
});
