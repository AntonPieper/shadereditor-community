// rotationMatrix, orientation and rotationVector, from the orientation events. The matrix and the angles are against
// north where the browser knows it; the rotation vector is the app's: how the phone lies, with no compass, from the plain
// event (the game rotation vector in Chrome on Android). Where that gives nothing, it is made from the matrix.
import { anglesOf, columnsOf, forScreen, matrixOf, vectorOf } from '../rotation.ts';
import type { Sense, Source } from '../sensing.ts';

export async function open({ values, allowed }: Sense): Promise<Source> {
	if (!await allowed) return { close() { } };
	const hasAbsolute = 'ondeviceorientationabsolute' in window;
	let isRelative = false;
	const show = (alpha: number | null, beta: number | null, gamma: number | null): void => {
		if (alpha === null || beta === null || gamma === null) return;
		const matrix = matrixOf(alpha, beta, gamma);
		// The matrix and the angles are of the screen as it is held; the rotation vector is of the phone.
		const shown = forScreen(matrix, screen.orientation?.angle ?? 0);
		values.rotationMatrix = columnsOf(shown);
		values.orientation = anglesOf(shown);
		if (!isRelative) values.rotationVector = vectorOf(matrix);
	};
	const relative = (event: DeviceOrientationEvent): void => {
		const { alpha, beta, gamma, webkitCompassHeading: heading } = event as DeviceOrientationEvent & { webkitCompassHeading?: number | null };
		if (alpha !== null && beta !== null && gamma !== null) {
			isRelative = true;
			values.rotationVector = vectorOf(matrixOf(alpha, beta, gamma));
		}
		// Without the absolute event (WebKit on iOS): the compass heading says where north is.
		if (!hasAbsolute) show(typeof heading === 'number' ? 360 - heading : alpha, beta, gamma);
	};
	const absolute = (event: DeviceOrientationEvent): void => show(event.alpha, event.beta, event.gamma);
	addEventListener('deviceorientation', relative);
	if (hasAbsolute) addEventListener('deviceorientationabsolute', absolute);
	return { close: () => { removeEventListener('deviceorientation', relative); if (hasAbsolute) removeEventListener('deviceorientationabsolute', absolute); } };
}
