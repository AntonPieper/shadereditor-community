// What the events of a phone become as readings of Android's sensors, against the formulas of SensorManager. What the
// app makes of the readings is the app's, and tested there. No browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldOf, gravityOf, matrixOf, vectorOf, type Matrix, type Vector } from '../gallery/rotation.ts';
import { phoneSentence } from '../pages/src/words.ts';

const near = (actual: readonly number[], expected: readonly number[], message = '', tolerance = 1e-9): void => {
	assert.equal(actual.length, expected.length, message);
	for (const [i, value] of expected.entries()) assert.ok(Math.abs((actual[i] ?? NaN) - value) < tolerance, `${message} [${i}]: ${actual.join(', ')} is not ${expected.join(', ')}`);
};
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vector): Vector => a.map(value => value / Math.hypot(...a)) as Vector;

/** SensorManager.getRotationMatrix. */
function matrixOfReadings(gravity: Vector, magnetic: Vector): Matrix {
	const east = unit(cross(magnetic, gravity));
	const up = unit(gravity);
	return [...east, ...cross(up, east), ...up];
}

/** SensorManager.getRotationMatrixFromVector. */
function matrixOfVector([x = 0, y = 0, z = 0, w = 0]: number[]): Matrix {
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

test('from the readings the app calculates how the phone lies, in known positions', () => {
	for (const [name, angles] of POSITIONS) {
		const matrix = matrixOf(...angles);
		near(matrixOfReadings(gravityOf(matrix), fieldOf(matrix)), matrix, `${name}: from gravity and the field`);
		const vector = vectorOf(matrix);
		near(matrixOfVector(vector), matrix, `${name}: from the rotation vector`, 1e-7);
		assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-9 && (vector[3] ?? NaN) >= 0, name);
	}
	near(matrixOf(0, 0, 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
	near(matrixOf(270, 0, 0).slice(3, 6), [-1, 0, 0], 'the top to the east: north is on the left');
	near(vectorOf(matrixOf(90, 0, 0)), [0, 0, Math.SQRT1_2, Math.SQRT1_2], 'a quarter turn counter-clockwise about up');
	near(gravityOf(matrixOf(0, 0, 0)), [0, 0, 9.80665], 'flat on the table: z is up');
});

test('the field the page pretends points into the ground, as it does in the north', () => {
	const [, north, up] = fieldOf(matrixOf(0, 0, 0));
	assert.ok(Math.abs(Math.atan2(up, north) + 1.1) < 0.05, 'about 63 degrees down in central Europe');
});

test('a phone turned through a full circle has no jump but the rotation vector\'s sign', () => {
	const sweeps: [name: string, at: (degrees: number) => Vector, from: number, to: number][] = [
		['alpha', degrees => [degrees, 30, 20], 0, 360],
		['beta', degrees => [20, degrees, 10], -180, 180],
		['gamma', degrees => [10, 20, degrees], -90, 90],
	];
	for (const [name, at, from, to] of sweeps) {
		let before: Matrix | null = null;
		let beforeVector: number[] | null = null;
		for (let degrees = from; degrees <= to; degrees += 0.5) {
			const matrix = matrixOf(...at(degrees));
			const vector = vectorOf(matrix);
			if (before && beforeVector) {
				for (const [i, value] of matrix.entries()) assert.ok(Math.abs(value - (before[i] ?? 0)) < 0.02, `${name} ${degrees}: the matrix jumps`);
				const same = Math.hypot(...vector.map((value, i) => value - (beforeVector?.[i] ?? 0)));
				const flipped = Math.hypot(...vector.map((value, i) => value + (beforeVector?.[i] ?? 0)));
				assert.ok(Math.min(same, flipped) < 0.02, `${name} ${degrees}: the rotation vector jumps`);
			}
			[before, beforeVector] = [matrix, vector];
		}
	}
});

test('what the sentence under the picture names is what no browser gives', () => {
	assert.equal(phoneSentence(new Set(['gravity', 'battery', 'micAmplitude'])), null);
	assert.equal(phoneSentence(new Set(['magnetic', 'orientation', 'mediaVolume'])), 'On the phone it feels the magnetic field of the earth and reads the media volume. Here it is drawn with that of central Europe and at a fixed volume.');
});

test('a shader that keeps what was drawn says that the page does not', () => {
	assert.equal(phoneSentence(new Set(['keep'])), 'On the phone it keeps what you made of it. Here it is drawn from the beginning each time.');
});
