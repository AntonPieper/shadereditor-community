// How the phone is turned, as SensorManager says it. A matrix is nine numbers by rows: the east, the north and the
// up of the world, each in the axes of the phone (x to the right, y up, z out of the screen).

export type Matrix = number[];
export type Vector = [x: number, y: number, z: number];

const RAD = Math.PI / 180;

/** The matrix of the angles of a `deviceorientation` event, in degrees: Z, then X, then Y, as the W3C has them. */
export function matrixOf(alpha: number, beta: number, gamma: number): Matrix {
	const [sA, sB, sG] = [alpha, beta, gamma].map(angle => Math.sin(angle * RAD)) as Vector;
	const [cA, cB, cG] = [alpha, beta, gamma].map(angle => Math.cos(angle * RAD)) as Vector;
	return [
		cA * cG - sA * sB * sG, -cB * sA, cG * sA * sB + cA * sG,
		cG * sA + cA * sB * sG, cA * cB, sA * sG - cA * cG * sB,
		-cB * sG, sB, cB * cG,
	];
}

/** The rotation vector that makes the matrix: a quaternion, x, y, z and w, with w never below 0. */
export function vectorOf(m: Matrix): number[] {
	const [r00 = 0, r01 = 0, r02 = 0, r10 = 0, r11 = 0, r12 = 0, r20 = 0, r21 = 0, r22 = 0] = m;
	let q: [x: number, y: number, z: number, w: number];
	if (r00 + r11 + r22 > 0) {
		const s = 2 * Math.sqrt(1 + r00 + r11 + r22);
		q = [(r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s, s / 4];
	} else if (r00 > r11 && r00 > r22) {
		const s = 2 * Math.sqrt(1 + r00 - r11 - r22);
		q = [s / 4, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s];
	} else if (r11 > r22) {
		const s = 2 * Math.sqrt(1 + r11 - r00 - r22);
		q = [(r01 + r10) / s, s / 4, (r12 + r21) / s, (r02 - r20) / s];
	} else {
		const s = 2 * Math.sqrt(1 + r22 - r00 - r11);
		q = [(r02 + r20) / s, (r12 + r21) / s, s / 4, (r10 - r01) / s];
	}
	const sign = q[3] < 0 ? -1 : 1;
	return q.map(part => part * sign);
}

/** SensorManager.GRAVITY_EARTH, in m/s². */
const GRAVITY_EARTH = 9.80665;

/** Gravity as the phone's accelerometer would feel it, in m/s²: the last row of the matrix (up, in the axes of the phone) at its full size. */
export const gravityOf = (m: Matrix): Vector => [(m[6] ?? 0) * GRAVITY_EARTH, (m[7] ?? 0) * GRAVITY_EARTH, (m[8] ?? 0) * GRAVITY_EARTH];

/** In µT, to the north and upwards: about what it is in central Europe, where the field points into the ground. */
const FIELD_NORTH = 20;
const FIELD_UP = -40;

/** The magnetic field of the earth as the phone's compass would feel it, in the axes of the phone. */
export const fieldOf = (m: Matrix): Vector => [3, 4, 5].map(i => FIELD_NORTH * (m[i] ?? 0) + FIELD_UP * (m[i + 3] ?? 0)) as Vector;
