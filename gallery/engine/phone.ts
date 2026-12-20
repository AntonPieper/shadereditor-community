// The phone a shader believes it runs on: held still at a reading angle, facing north.

type Vector = [x: number, y: number, z: number];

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
	const [r00, r01, r02] = east;
	const [r10, r11, r12] = north;
	const [r20, r21, r22] = up;

	// SensorManager.getOrientation
	const azimuth = Math.atan2(r01, r11);
	const pitch = Math.asin(-r21);
	const roll = Math.atan2(-r20, r22);

	// The rotation vector of the same matrix: the x, y and z of its quaternion.
	const w = Math.sqrt(Math.max(0, 1 + r00 + r11 + r22)) / 2;

	// SensorManager.getInclination: below zero where the field points into the ground, as it does in the north.
	const inclination = Math.atan2(dot(magnetic, up), dot(magnetic, north));
	const sin = Math.sin(inclination);
	const cos = Math.cos(inclination);

	return {
		orientation: [azimuth, pitch, roll],
		rotationVector: [(r21 - r12) / (4 * w), (r02 - r20) / (4 * w), (r10 - r01) / (4 * w)],
		inclination: [inclination],
		// GLSL takes a matrix column by column.
		rotationMatrix: [r00, r10, r20, r01, r11, r21, r02, r12, r22],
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
