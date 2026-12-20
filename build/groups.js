'use strict';
// Groups come from the code, not from the author: which of the app's builtin uniforms a shader's
// code (its passes and what they include, comments left out) declares and then uses.
const { lex, BUILTIN_NAMES } = require('./project');

/** The groups, in the order a list shows them; `wallpaper` is decided from what is measured (checks.js). */
const GROUPS = ['touch', 'tilt', 'sound', 'camera', 'clock', 'phone', 'multipass', 'wallpaper'];

const OF = {
	touch: ['touch', 'touchStart', 'mouse', 'pointerCount', 'pointers'],
	tilt: ['gravity', 'linear', 'gyroscope', 'magnetic', 'rotationVector', 'rotationMatrix', 'orientation', 'inclinationMatrix', 'inclination'],
	sound: ['micAmplitude'],
	camera: ['cameraBack', 'cameraFront', 'cameraOrientation', 'cameraAddent'],
	clock: ['date', 'daytime'],
	phone: ['battery', 'powerConnected', 'notificationCount', 'lastNotificationTime', 'nightMode', 'mediaVolume', 'light', 'pressure', 'proximity'],
};

/** The builtin uniforms that `code` ([{ file, text }]) declares and uses. */
function usedBuiltins(code) {
	const text = code.map(c => lex(c.text).code.join('\n')).join('\n');
	const declared = new Set();
	const body = text.replace(/\buniform\b([^;]*);/g, (_, decl) => {
		// "highp vec2 a, b[2]" -> a, b: the last word of each declarator, before an array size or an initialiser
		for (const d of decl.split(',')) { const m = /(\w+)\s*(?:\[[^\]]*\])?\s*(?:=.*)?$/.exec(d.trim()); if (m) declared.add(m[1]); }
		return ' ';
	});
	return new Set([...declared].filter(n => BUILTIN_NAMES.has(n) && new RegExp(`\\b${n}\\b`).test(body)));
}

/** { groups, uses }: the groups the code puts a shader in (all but wallpaper), the builtins it uses. */
function groupsOf(code, passes) {
	const uses = usedBuiltins(code);
	const groups = Object.keys(OF).filter(g => OF[g].some(n => uses.has(n)));
	if (passes > 1) groups.push('multipass');
	return { groups, uses };
}

module.exports = { GROUPS, groupsOf, usedBuiltins };
