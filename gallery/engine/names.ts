// Which uniforms of the app come from which source of the phone (sources/), whoever asks.

export const GIVEN_BY = {
	motion: ['gravity', 'linear', 'gyroscope'],
	orientation: ['rotationVector', 'rotationMatrix', 'orientation'],
	camera: ['cameraBack', 'cameraFront'],
	microphone: ['micAmplitude'],
	battery: ['battery', 'powerConnected'],
	night: ['nightMode'],
};

/** Every uniform a source gives, with the ones that come with the camera's picture and with each start. */
export const GIVEN: readonly string[] = [...Object.values(GIVEN_BY).flat(), 'cameraOrientation', 'cameraAddent', 'startRandom'];
