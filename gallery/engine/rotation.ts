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

/** Which columns of the matrix, and with which sign, are the new x and y of a screen turned by 90, 180 or 270 degrees. */
const TURNED: Record<number, [[number, number], [number, number]]> = { 90: [[1, -1], [0, 1]], 180: [[0, -1], [1, -1]], 270: [[1, 1], [0, -1]] };

/** The matrix for a screen turned `angle` degrees counter-clockwise: remapCoordinateSystem as the app calls it. */
export function forScreen(matrix: Matrix, angle: number): Matrix {
	const turned = TURNED[angle];
	if (!turned) return matrix;
	const [[x, sx], [y, sy]] = turned;
	return matrix.map((_, i) => {
		const row = i - i % 3;
		const column = i % 3;
		return column === 2 ? matrix[i] ?? 0 : (matrix[row + (column === 0 ? x : y)] ?? 0) * (column === 0 ? sx : sy);
	});
}

/** SensorManager.getOrientation: azimuth, pitch and roll. */
export const anglesOf = (m: Matrix): Vector => [Math.atan2(m[1] ?? 0, m[4] ?? 0), Math.asin(Math.max(-1, Math.min(1, -(m[7] ?? 0)))), Math.atan2(-(m[6] ?? 0), m[8] ?? 0)];

/** The x, y and z of the rotation vector (the quaternion, with w never below 0) that makes the matrix. */
export function vectorOf(m: Matrix): Vector {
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
	return [q[0] * sign, q[1] * sign, q[2] * sign];
}

/** What GLSL takes for a mat3: column by column. */
export const columnsOf = (m: Matrix): Matrix => [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => m[i] ?? 0);

/** The vector, turned as the gyroscope says: `rate` in rad/s about x, y and z, for `seconds`. */
export function turned([x, y, z]: Vector, rate: Vector, seconds: number): Vector {
	const speed = Math.hypot(...rate);
	const [ax, ay, az] = speed > 1e-6 ? rate.map(r => r / speed) as Vector : rate;
	const sin = Math.sin(speed * seconds / 2);
	const [qx, qy, qz, qw] = [sin * ax, sin * ay, sin * az, Math.cos(speed * seconds / 2)];
	// getRotationMatrixFromVector, by rows, times the vector.
	return [
		(1 - 2 * (qy * qy + qz * qz)) * x + 2 * (qx * qy - qz * qw) * y + 2 * (qx * qz + qy * qw) * z,
		2 * (qx * qy + qz * qw) * x + (1 - 2 * (qx * qx + qz * qz)) * y + 2 * (qy * qz - qx * qw) * z,
		2 * (qx * qz - qy * qw) * x + 2 * (qy * qz + qx * qw) * y + (1 - 2 * (qx * qx + qy * qy)) * z,
	];
}

/** SensorManager.GRAVITY_EARTH, in m/s². */
const GRAVITY_EARTH = 9.80665;

/** Gravity as the phone's accelerometer would feel it, in m/s²: the last row of the matrix (up, in the axes of the phone) at its full size. */
export const gravityOf = (m: Matrix): Vector => [(m[6] ?? 0) * GRAVITY_EARTH, (m[7] ?? 0) * GRAVITY_EARTH, (m[8] ?? 0) * GRAVITY_EARTH];

/**
 * The vector (1, 1, 1) turned by how the phone lies now against how it lay at the start (`from`): the rows of each
 * matrix are the world's axes in the axes of the phone, so `from`ᵀ · `now` takes the phone as it is to the phone as it was.
 * It depends on the two positions and on nothing between them.
 */
export function spunSince(from: Matrix, now: Matrix): Vector {
	const sum = [0, 1, 2].map(k => (now[3 * k] ?? 0) + (now[3 * k + 1] ?? 0) + (now[3 * k + 2] ?? 0));
	return [0, 1, 2].map(i => sum.reduce((total, value, k) => total + (from[3 * k + i] ?? 0) * value, 0)) as Vector;
}
