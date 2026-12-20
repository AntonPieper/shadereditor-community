// rotationMatrix, orientation and rotationVector, from the orientation events: against north where the browser knows it.
import { anglesOf, columnsOf, forScreen, matrixOf, vectorOf } from '../rotation.ts';
import type { Sense, Source } from '../sensing.ts';

export async function open({ values, allowed }: Sense): Promise<Source> {
	if (!await allowed) return { close() { } };
	const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
	const handle = (event: DeviceOrientationEvent): void => {
		const { beta, gamma, webkitCompassHeading: heading } = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
		const alpha = typeof heading === 'number' ? 360 - heading : event.alpha;
		if (alpha === null || beta === null || gamma === null) return;
		const matrix = matrixOf(alpha, beta, gamma);
		// The matrix and the angles are of the screen as it is held; the rotation vector is of the phone.
		const shown = forScreen(matrix, screen.orientation?.angle ?? 0);
		values.rotationMatrix = columnsOf(shown);
		values.orientation = anglesOf(shown);
		values.rotationVector = vectorOf(matrix);
	};
	addEventListener(type, handle);
	return { close: () => removeEventListener(type, handle) };
}
