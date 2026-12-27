// The events of a phone that moves, as the readings of Android's sensors. How the phone lies comes from the plain
// orientation event (the game rotation vector in Chrome on Android, CoreMotion's attitude on an iPhone), and where north
// is from the absolute one or an iPhone's compass heading; from both follow what its sensors of gravity and of the
// magnetic field say. The rest is in the motion event, gravity too where the other one has no angles.
import type { AppEngine } from '../engine.ts';
import { fieldOf, gravityOf, matrixOf, vectorOf, type Vector } from '../rotation.ts';
import type { Source } from '../senses.ts';
import { ACCELEROMETER, GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR } from '../sensors.ts';

const RAD = Math.PI / 180;

interface Triple { x: number | null; y: number | null; z: number | null }

const triple = (from: Triple | null): Vector | null => from && from.x !== null && from.y !== null && from.z !== null ? [from.x, from.y, from.z] : null;

/** Tell the engine what the phone does. `wanted` has the sensors it reads, which may change; `answered`: it says something. */
export function open(engine: Pick<AppEngine, 'sensed' | 'felt'>, wanted: ReadonlySet<number>, answered: () => void = () => {}): Source {
	const tell = (type: number, values: readonly number[], time: number): void => {
		if (wanted.has(type)) engine.sensed(type, new Float32Array(values), time);
	};
	// WebKit on iOS (the only one that has a compass heading) gives CoreMotion's numbers as they are: the acceleration with
	// gravity and the user's acceleration have the opposite sign of Android's and of the W3C's (a phone flat on a table
	// has z = -9.8, one pushed to the right x < 0).
	const sign = 'webkitCompassHeading' in DeviceOrientationEvent.prototype ? -1 : 1;
	const hasAbsolute = 'ondeviceorientationabsolute' in window;
	let liesKnown = false;
	/** The absolute event has spoken. A phone without a compass has none, and north is then where the plain one has it. */
	let northKnown = false;
	/** The last reading of the compass. */
	let field: Vector | null = null;

	const tellNorth = (alpha: number, beta: number, gamma: number, time: number): void => {
		const matrix = matrixOf(alpha, beta, gamma);
		field = fieldOf(matrix);
		tell(MAGNETIC_FIELD, field, time);
		tell(ROTATION_VECTOR, vectorOf(matrix), time);
		// A browser that has no plain event.
		if (!liesKnown) tellLies(matrix, time);
	};
	const tellLies = (matrix: number[], time: number): void => {
		tell(GRAVITY, gravityOf(matrix), time);
		tell(GAME_ROTATION_VECTOR, vectorOf(matrix), time);
	};
	const relative = (event: DeviceOrientationEvent): void => {
		const { alpha, beta, gamma, timeStamp, webkitCompassHeading: heading } = event as DeviceOrientationEvent & { webkitCompassHeading?: number | null };
		if (alpha === null || beta === null || gamma === null) return;
		answered();
		liesKnown = true;
		tellLies(matrixOf(alpha, beta, gamma), timeStamp);
		if (!northKnown) tellNorth(typeof heading === 'number' ? 360 - heading : alpha, beta, gamma, timeStamp);
	};
	const absolute = ({ alpha, beta, gamma, timeStamp }: DeviceOrientationEvent): void => {
		if (alpha === null || beta === null || gamma === null) return;
		answered();
		northKnown = true;
		tellNorth(alpha, beta, gamma, timeStamp);
	};
	const move = ({ accelerationIncludingGravity, acceleration, rotationRate, timeStamp }: DeviceMotionEvent): void => {
		const total = triple(accelerationIncludingGravity);
		const user = triple(acceleration);
		// The W3C's alpha, beta and gamma are the rates about x, y and z, turned as Android's are, in degrees a second.
		const { alpha = null, beta = null, gamma = null } = rotationRate ?? {};
		const rate = triple({ x: alpha, y: beta, z: gamma });
		if (rate || total) answered();
		if (rate) tell(GYROSCOPE, rate.map(value => value * RAD), timeStamp);
		if (total) tell(ACCELEROMETER, total.map(value => sign * value), timeStamp);
		if (user) tell(LINEAR_ACCELERATION, user.map(value => sign * value), timeStamp);
		if (total && user && !liesKnown) tell(GRAVITY, total.map((value, i) => sign * (value - (user[i] ?? 0))), timeStamp);
		if (total && !user) engine.felt(new Float32Array(total.map(value => sign * value)), timeStamp, !liesKnown);
	};
	addEventListener('devicemotion', move);
	addEventListener('deviceorientation', relative);
	if (hasAbsolute) addEventListener('deviceorientationabsolute', absolute);
	return {
		// Android's compass goes on while the phone lies still, and the app smooths over its readings. A browser says
		// nothing until the phone is turned.
		update() {
			if (field) tell(MAGNETIC_FIELD, field, performance.now());
		},
		close() {
			removeEventListener('devicemotion', move);
			removeEventListener('deviceorientation', relative);
			if (hasAbsolute) removeEventListener('deviceorientationabsolute', absolute);
		},
	};
}
