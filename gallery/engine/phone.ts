// The phone a shader believes it runs on: held still at a reading angle, facing north.

import { anglesOf, columnsOf, vectorOf, type Vector } from './rotation.ts';

const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vector): Vector => {
	const length = Math.hypot(...a);
	return [a[0] / length, a[1] / length, a[2] / length];
};

/** In m/s² and µT, along the axes of the phone: x to the right, y up, z out of the screen. */
const GRAVITY: Vector = [0, 6.9, 6.9];
const MAGNETIC: Vector = [0, -14.1, -42.4];

/** How the phone is held, worked out from gravity and the magnetic field with SensorManager's formulas. */
function orientationOf(gravity: Vector, magnetic: Vector) {
	// The axes of the world, as the phone sees them.
	const east = unit(cross(magnetic, gravity));
	const up = unit(gravity);
	const north = cross(up, east);
	// SensorManager.getRotationMatrix has them as its rows.
	const matrix = [...east, ...north, ...up];

	// SensorManager.getInclination: below zero where the field points into the ground, as it does in the north.
	const inclination = Math.atan2(dot(magnetic, up), dot(magnetic, north));
	const sin = Math.sin(inclination);
	const cos = Math.cos(inclination);

	return {
		orientation: anglesOf(matrix),
		rotationVector: vectorOf(matrix),
		inclination: [inclination],
		rotationMatrix: columnsOf(matrix),
		inclinationMatrix: [1, 0, 0, 0, cos, -sin, 0, sin, cos],
	};
}

/** What the phone's sensors and its system say, by the names of the uniforms. */
export const PHONE = {
	gravity: GRAVITY,
	magnetic: MAGNETIC,
	...orientationOf(GRAVITY, MAGNETIC),
	linear: [0, 0, 0],
	gyroscope: [0, 0, 0],
	light: [400],
	pressure: [1013],
	proximity: [5],
	nightMode: [1],
	notificationCount: [0],
	lastNotificationTime: [3600],
	battery: [0.7],
	powerConnected: [0],
	mediaVolume: [0.5],
	micAmplitude: [0],
	offset: [0.5, 0],
	startRandom: [0.314],
};
