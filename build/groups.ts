// Groups come from the code, not from the author: which of the app's builtin uniforms a shader's
// code (its passes and what they include, comments left out) declares and then uses.
import type { Group } from '../format/site.ts';
import { glslLines } from './comments.ts';
import { BUILTIN_NAMES, type SourceFile } from './project.ts';

/** The groups, in the order a list shows them. */
export const GROUPS: readonly Group[] = ['touch', 'tilt', 'sound', 'camera', 'clock', 'phone', 'multipass', 'wallpaper'];

/** The groups that a uniform puts a shader in, in the order of GROUPS. */
const UNIFORMS: [Group, string[]][] = [
	['touch', ['touch', 'touchStart', 'mouse', 'pointerCount', 'pointers']],
	['tilt', ['gravity', 'linear', 'gyroscope', 'magnetic', 'rotationVector', 'rotationMatrix', 'orientation', 'inclinationMatrix', 'inclination']],
	['sound', ['micAmplitude']],
	['camera', ['cameraBack', 'cameraFront', 'cameraOrientation', 'cameraAddent']],
	['clock', ['date', 'daytime']],
	['phone', ['battery', 'powerConnected', 'notificationCount', 'lastNotificationTime', 'nightMode', 'mediaVolume', 'light', 'pressure', 'proximity']],
];

/** The builtin uniforms that `code` declares and uses. */
export function usedBuiltins(code: SourceFile[]): Set<string> {
	const text = code.flatMap(file => glslLines(file.text).map(line => line.code)).join('\n');
	const declared = new Set<string>();
	const body = text.replace(/\buniform\b([^;]*);/g, (_, declaration: string) => {
		// "highp vec2 a, b[2]" declares a and b: the last word of each part, before an array size or an initialiser.
		for (const part of declaration.split(',')) {
			const name = /(\w+)\s*(?:\[[^\]]*\])?\s*(?:=.*)?$/.exec(part.trim())?.[1];
			if (name) declared.add(name);
		}
		return ' ';
	});
	const used = [...declared].filter(name => BUILTIN_NAMES.has(name) && new RegExp(`\\b${name}\\b`).test(body));
	return new Set(used);
}

/** The groups the code puts a shader in: all but `wallpaper`, which is decided from what is measured (draw.ts). */
export function groupsOf(uses: ReadonlySet<string>, framePasses: number): Group[] {
	const groups = UNIFORMS.filter(([, names]) => names.some(name => uses.has(name))).map(([group]) => group);
	if (framePasses > 1) groups.push('multipass');
	return groups;
}
