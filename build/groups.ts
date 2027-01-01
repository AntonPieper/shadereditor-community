// Groups come from the code, not from the author: which of the app's builtin uniforms a shader's
// code (its passes and what they include, comments left out) declares and then uses.
import type { Group } from '../format/site.ts';

/** The groups, in the order a list shows them. */
export const GROUPS: readonly Group[] = ['touch', 'tilt', 'sound', 'camera', 'clock', 'phone', 'multipass', 'wallpaper'];

/** The groups that a uniform, or an input of a word (`uniform sampler2D microphoneSamples`), or a list (`uniform vec4 touchEvents[32]`), puts a shader in, in the order of GROUPS. */
const UNIFORMS: [Group, string[]][] = [
	['touch', ['touch', 'touchStart', 'mouse', 'pointerCount', 'pointers', 'input touchEvents']],
	['tilt', ['gravity', 'linear', 'gyroscope', 'magnetic', 'rotationVector', 'rotationMatrix', 'orientation', 'inclinationMatrix', 'inclination',
		'input accelerometerReadings', 'input gyroscopeReadings', 'input magneticReadings',
		'input gyroscopeUncalibratedReadings', 'input magneticUncalibratedReadings']],
	['sound', ['micAmplitude', 'input microphoneSamples', 'input playbackSamples']],
	['camera', ['cameraBack', 'cameraFront', 'cameraOrientation', 'cameraAddent', 'input cameraBackExposures', 'input cameraFrontExposures']],
	['clock', ['date', 'daytime', 'utcOffset']],
	['phone', ['battery', 'powerConnected', 'notificationCount', 'lastNotificationTime', 'nightMode', 'mediaVolume', 'light', 'pressure', 'proximity',
		'input lightReadings', 'input pressureReadings', 'input proximityReadings', 'input notificationEvents', 'input batteryReadings',
		'weatherAge', 'weatherTemperature', 'weatherRain', 'weatherSnow', 'weatherCloudCover', 'weatherWind', 'weatherVisibility', 'weatherThunder', 'location']],
];

/** The uniforms that `code`, which has no comments, declares and uses. */
export function usedUniforms(code: string): Set<string> {
	const declared = new Set<string>();
	const body = code.replace(/\buniform\b([^;]*);/g, (_, declaration: string) => {
		// "highp vec2 a, b[2]" declares a and b: the last word of each part, before an array size or an initialiser.
		for (const part of declaration.split(',')) {
			const name = /(\w+)\s*(?:\[[^\]]*\])?\s*(?:=.*)?$/.exec(part.trim())?.[1];
			if (name) declared.add(name);
		}
		return ' ';
	});
	return new Set([...declared].filter(name => new RegExp(`\\b${name}\\b`).test(body)));
}

/** The groups the code puts a shader in: all but `wallpaper`, which its author has to say too (draw.ts). */
export function groupsOf(uses: ReadonlySet<string>, framePasses: number): Group[] {
	const groups = UNIFORMS.filter(([, names]) => names.some(name => uses.has(name))).map(([group]) => group);
	if (framePasses > 1) groups.push('multipass');
	return groups;
}
