// gravity, linear and gyroscope, as the app has them: gravity and gyroscope from how the phone lies (the plain orientation
// event, which is the game rotation vector in Chrome on Android and CoreMotion's attitude on an iPhone), linear from the
// motion event. Where the orientation event gives nothing (no sensor, nulls), they are worked out from the motion event.
import { gravityOf, matrixOf, spunSince, turned, type Matrix, type Vector } from '../rotation.ts';
import type { Sense, Source } from '../sensing.ts';

interface Triple { x: number | null; y: number | null; z: number | null }

const triple = (from: Triple | null): Vector | null => from && from.x !== null && from.y !== null && from.z !== null ? [from.x, from.y, from.z] : null;

export async function open({ values, allowed }: Sense): Promise<Source> {
	if (!await allowed) return { close() { } };
	// WebKit on iOS (the only one that has a compass heading) gives CoreMotion's numbers as they are: the acceleration with
	// gravity and the user's acceleration have the opposite sign of Android's and of the W3C's (a phone flat on a table
	// has z = -9.8, one pushed to the right x < 0). The app's sensors have Android's.
	const sign = 'webkitCompassHeading' in DeviceOrientationEvent.prototype ? -1 : 1;
	let last = 0;
	let low: Vector = [0, 0, 0];
	let spin: Vector = [1, 1, 1];
	// How the phone lay at the first reading of the orientation event; null until it gives one.
	let start: Matrix | null = null;
	const lies = (event: DeviceOrientationEvent): void => {
		const { alpha, beta, gamma } = event;
		if (alpha === null || beta === null || gamma === null) return;
		const matrix = matrixOf(alpha, beta, gamma);
		start ??= matrix;
		values.gravity = gravityOf(matrix);
		values.gyroscope = spunSince(start, matrix);
	};
	const handle = ({ accelerationIncludingGravity, acceleration, rotationRate, timeStamp }: DeviceMotionEvent): void => {
		const seconds = (timeStamp - last) / 1000;
		const isFirst = last === 0;
		last = timeStamp;
		const total = triple(accelerationIncludingGravity);
		const user = triple(acceleration);
		if (total) {
			// The accelerometer's way, as the app has it where there is no gravity sensor: 0.8 of the old, 0.2 of the new.
			const felt = total.map(value => value * sign) as Vector;
			if (!isFirst) low = low.map((value, i) => 0.8 * value + 0.2 * (felt[i] ?? 0)) as Vector;
			if (user) values.linear = user.map(value => value * sign);
			else if (!isFirst) values.linear = felt.map((value, i) => value - (low[i] ?? 0));
			if (!start) {
				if (user) values.gravity = total.map((value, i) => sign * (value - (user[i] ?? 0)));
				else if (!isFirst) values.gravity = low;
			}
		}
		// Chrome and WebKit give the rate about x, y and z as alpha, beta and gamma, in degrees a second.
		if (!start && rotationRate && rotationRate.alpha !== null && rotationRate.beta !== null && rotationRate.gamma !== null && !isFirst) {
			const rate = [rotationRate.alpha, rotationRate.beta, rotationRate.gamma].map(degrees => degrees * Math.PI / 180) as Vector;
			spin = turned(spin, rate, seconds);
			values.gyroscope = spin;
		}
	};
	addEventListener('devicemotion', handle);
	addEventListener('deviceorientation', lies);
	return { close: () => { removeEventListener('devicemotion', handle); removeEventListener('deviceorientation', lies); } };
}
