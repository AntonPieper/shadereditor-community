// What the sensors of a phone become: the arithmetic of the uniforms, against the formulas of the app
// (SensorManager, the listeners). No browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PHONE } from '../gallery/engine/phone.ts';
import { anglesOf, columnsOf, forScreen, matrixOf, turned, vectorOf, type Matrix, type Vector } from '../gallery/engine/rotation.ts';
import { GIVEN } from '../gallery/engine/names.ts';
import { MOTION, NOT_GIVEN, phoneSentence } from '../pages/src/words.ts';

const near = (actual: readonly number[], expected: readonly number[], message = '', tolerance = 1e-9): void => {
	assert.equal(actual.length, expected.length, message);
	for (const [i, value] of expected.entries()) assert.ok(Math.abs((actual[i] ?? NaN) - value) < tolerance, `${message} [${i}]: ${actual.join(', ')} is not ${expected.join(', ')}`);
};
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vector): Vector => a.map(value => value / Math.hypot(...a)) as Vector;

/** SensorManager.getRotationMatrix, from what the phone's accelerometer and magnetometer would say at these angles. */
function theApp(alpha: number, beta: number, gamma: number): Matrix {
	const world = matrixOf(alpha, beta, gamma);
	const row = (i: number): Vector => [world[3 * i] ?? 0, world[3 * i + 1] ?? 0, world[3 * i + 2] ?? 0];
	const [north, up] = [row(1), row(2)];
	// Gravity points up as the accelerometer feels it; the field has 20 µT to the north and 40 µT into the ground.
	const gravity = up.map(value => value * 9.81) as Vector;
	const magnetic = north.map((value, i) => 20 * value - 40 * (up[i] ?? 0)) as Vector;
	const east = unit(cross(magnetic, gravity));
	const down = unit(gravity);
	return [...east, ...cross(down, east), ...down];
}

/** SensorManager.getRotationMatrixFromVector for a rotation vector of three. */
function matrixOfVector([x, y, z]: Vector): Matrix {
	const w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
	return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

const POSITIONS: [name: string, angles: Vector][] = [
	['flat on the table, the top to the north', [0, 0, 0]],
	['upright, facing the north', [0, 85, 0]],
	['on its left side', [0, 5, -80]],
	['on its right side', [30, 10, 80]],
	['upside down, the screen to the table', [0, 180, 0]],
	['flat, the top to the south', [180, 0, 0]],
	['flat, the top to the east', [270, 0, 0]],
	['held at an angle, turned to the west', [90, 40, -25]],
];

test('the six uniforms of a phone in known positions are what the app\'s formulas give', () => {
	for (const [name, angles] of POSITIONS) {
		const matrix = matrixOf(...angles);
		near(matrix, theApp(...angles), name);
		const [x, y, z] = vectorOf(matrix);
		near(matrixOfVector([x, y, z]), matrix, `${name}: the rotation vector makes the matrix again`, 1e-7);
		assert.ok(Math.hypot(x, y, z) <= 1 + 1e-9, name);
		near(columnsOf(matrix).slice(0, 3), [0, 3, 6].map(i => matrix[i] ?? 0), `${name}: GLSL has columns`);
	}
	near(matrixOf(0, 0, 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
	near(anglesOf(matrixOf(0, 0, 0)), [0, 0, 0], 'flat, to the north');
	near(anglesOf(matrixOf(270, 0, 0)), [Math.PI / 2, 0, 0], 'turned to the east: the azimuth is a quarter turn');
	near(anglesOf(matrixOf(90, 0, 0)), [-Math.PI / 2, 0, 0], 'to the west');
	near(anglesOf(matrixOf(0, 85, 0)), [0, -85 * Math.PI / 180, 0], 'upright: the pitch is -90 degrees at the most');
	const flipped = vectorOf(matrixOf(0, 180, 0));
	near(flipped.map(Math.abs), [1, 0, 0], 'upside down is a half turn about x, where the rotation vector has no w to divide by', 1e-9);
	near(vectorOf(matrixOf(0, 0, 0)), [0, 0, 0]);
	near(vectorOf(matrixOf(90, 0, 0)), [0, 0, Math.sin(Math.PI / 4)], 'a quarter turn counter-clockwise about up', 1e-9);
	assert.deepEqual(PHONE.rotationVector.length, 3);
});

test('a screen that is turned has the matrix of the app\'s remapCoordinateSystem', () => {
	const flat = matrixOf(0, 0, 0);
	near(anglesOf(forScreen(flat, 0)), [0, 0, 0]);
	// Its top is where the phone's x points when the screen is turned a quarter: east, for a phone whose top is to the north.
	near(anglesOf(forScreen(flat, 90)), [Math.PI / 2, 0, 0], 'ROTATION_90');
	near(anglesOf(forScreen(flat, 270)), [-Math.PI / 2, 0, 0], 'ROTATION_270');
	assert.ok(Math.abs(anglesOf(forScreen(flat, 180))[0] ?? 0) - Math.PI < 1e-9, 'ROTATION_180');
	for (const angle of [0, 90, 180, 270]) {
		const turnedMatrix = forScreen(matrixOf(40, 25, -15), angle);
		const [r, s, t] = [0, 3, 6].map(i => turnedMatrix.slice(i, i + 3) as Vector) as [Vector, Vector, Vector];
		near(cross(r, s), t, `${angle}: still a rotation`);
	}
});

test('a phone turned through a full circle has no jump but the ones of getOrientation and of the rotation vector\'s sign', () => {
	const sweeps: [name: string, at: (degrees: number) => Vector, from: number, to: number][] = [
		['alpha', degrees => [degrees, 30, 20], 0, 360],
		['beta', degrees => [20, degrees, 10], -180, 180],
		['gamma', degrees => [10, 20, degrees], -90, 90],
	];
	for (const [name, at, from, to] of sweeps) {
		let before: Matrix | null = null;
		let beforeAngles: Vector | null = null;
		let beforeVector: Vector | null = null;
		for (let degrees = from; degrees <= to; degrees += 0.5) {
			const matrix = matrixOf(...at(degrees));
			const angles = anglesOf(matrix);
			const vector = vectorOf(matrix);
			if (before && beforeAngles && beforeVector) {
				for (const [i, value] of matrix.entries()) assert.ok(Math.abs(value - (before[i] ?? 0)) < 0.02, `${name} ${degrees}: the matrix jumps`);
				// Where the top of the phone points up or down, getOrientation has no azimuth: it turns by a half circle.
				const isUpright = Math.abs(angles[1]) > 1.4 || Math.abs(beforeAngles[1]) > 1.4;
				for (const [i, value] of angles.entries()) if (!isUpright) {
					const step = Math.abs(value - (beforeAngles[i] ?? 0));
					assert.ok(Math.min(step, Math.abs(step - 2 * Math.PI)) < 0.05, `${name} ${degrees}: angle ${i} jumps by ${step}`);
				}
				const same = Math.hypot(...vector.map((value, i) => value - (beforeVector?.[i] ?? 0)));
				const flipped = Math.hypot(...vector.map((value, i) => value + (beforeVector?.[i] ?? 0)));
				assert.ok(Math.min(same, flipped) < 0.02, `${name} ${degrees}: the rotation vector jumps`);
			}
			[before, beforeAngles, beforeVector] = [matrix, angles, vector];
		}
	}
});

test('the gyroscope turns the vector as the app turns it', () => {
	near(turned([1, 0, 0], [0, 0, Math.PI / 2], 1), [0, 1, 0], 'a quarter turn about z');
	near(turned([1, 1, 1], [0, 0, 0], 1), [1, 1, 1], 'no rate, no turn');
	near(turned([0, 1, 0], [Math.PI, 0, 0], 0.5), [0, 0, 1], 'a quarter turn about x');
	const long = turned([1, 1, 1], [0.3, -2, 1], 0.1);
	assert.ok(Math.abs(Math.hypot(...long) - Math.sqrt(3)) < 1e-12, 'its length stays');
});

test('what the sentence under the picture names is what no source gives', () => {
	const given = new Set(GIVEN);
	for (const name of Object.keys(PHONE)) {
		const missing = NOT_GIVEN.some(({ names }) => names.includes(name));
		assert.equal(given.has(name) || name === 'offset', !missing, `${name}: given by a source, or named as not given, and not both`);
	}
	for (const name of MOTION) assert.ok(given.has(name), name);
	assert.equal(phoneSentence(new Set(['gravity', 'battery', 'micAmplitude'])), null);
	assert.equal(phoneSentence(new Set(['magnetic', 'orientation', 'mediaVolume'])), 'On the phone it feels the magnetic field of the earth and reads the media volume. Here it is drawn with a fixed magnetic field and at a fixed volume.');
});
