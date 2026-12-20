// gravity, linear and gyroscope, from the motion events: the app's listeners, with what a browser gives instead.
import { turned, type Vector } from '../rotation.ts';
import type { Sense, Source } from '../sensing.ts';

interface Triple { x: number | null; y: number | null; z: number | null }

const triple = (from: Triple | null): Vector | null => from && from.x !== null && from.y !== null && from.z !== null ? [from.x, from.y, from.z] : null;

export async function open({ values, allowed }: Sense): Promise<Source> {
	if (!await allowed) return { close() { } };
	// WebKit on iOS (the only one that has a compass heading) gives the acceleration with gravity the sign of gravity itself;
	// the app's gravity sensor has the opposite.
	const sign = 'webkitCompassHeading' in DeviceOrientationEvent.prototype ? -1 : 1;
	let last = 0;
	let low: Vector = [0, 0, 0];
	let spin: Vector = [1, 1, 1];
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
			if (user) values.gravity = total.map((value, i) => sign * (value - (user[i] ?? 0)));
			else if (!isFirst) values.gravity = low;
			if (user) values.linear = user;
			else if (!isFirst) values.linear = felt.map((value, i) => value - (low[i] ?? 0));
		}
		// Chrome and WebKit give the rate about x, y and z as alpha, beta and gamma, in degrees a second.
		if (rotationRate && rotationRate.alpha !== null && rotationRate.beta !== null && rotationRate.gamma !== null && !isFirst) {
			const rate = [rotationRate.alpha, rotationRate.beta, rotationRate.gamma].map(degrees => degrees * Math.PI / 180) as Vector;
			spin = turned(spin, rate, seconds);
			values.gyroscope = spin;
		}
	};
	addEventListener('devicemotion', handle);
	return { close: () => removeEventListener('devicemotion', handle) };
}
