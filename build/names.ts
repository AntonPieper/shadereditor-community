// The paths a shader writes and the names in them, by the app's rules (ProjectPath, Naming).

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
/** Characters that change the direction of text or show nothing. */
const UNSEEN = /[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
/** What no folder holds in a name, besides control characters and the "/" between names. */
const INVALID = /[\\":*?<>|]/;
const DRIVE = /^[A-Za-z]:/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** Why `ref`, as a shader writes it, is no path the app takes; null when it is one. */
function pathProblem(ref: string): string | null {
	if (!ref) return 'the path is empty';
	if (CONTROL.test(ref)) return 'the path has a control character';
	if (ref.includes('"')) return 'the path has a double quote';
	if (ref.includes('\\')) return 'the path has a backslash, use / instead';
	if (ref.startsWith('/')) return 'the path is absolute';
	if (DRIVE.test(ref) || SCHEME.test(ref)) return 'the path is a drive or an address, not a path in the folder';
	return null;
}

/** Why one name of a path cannot be a name in the app's library; null when it can (Naming.check, the zip's rule). */
export function nameProblem(name: string): string | null {
	if (!name.trim()) return 'a name is empty';
	if (INVALID.test(name) || CONTROL.test(name)) return `"${name.replace(CONTROLS, '?')}" has a character that no folder holds in a name`;
	if (UNSEEN.test(name)) return `"${name}" has a character that changes the direction of text or shows nothing`;
	if (name.startsWith('.')) return `"${name}" starts with a dot; the app does not share such a file, so it would be missing`;
	if (Buffer.byteLength(name) > 255) return `"${name.slice(0, 30)}…" is longer than a name may be`;
	return null;
}

export type Resolved = { rel: string } | { error: string };

/** The path `ref` names in the file `from`, relative to the root and in NFC. */
export function resolveRef(ref: string, from: string): Resolved {
	const problem = pathProblem(ref);
	if (problem) return { error: `"${ref.replace(CONTROLS, '?').slice(0, 80)}": ${problem}` };
	const names = from.split('/').slice(0, -1);
	for (const name of ref.normalize('NFC').split('/')) {
		if (name === '' || name === '.') continue;
		if (name !== '..') {
			names.push(name);
			continue;
		}
		if (!names.length) return { error: `"${ref}" leaves the folder` };
		names.pop();
	}
	if (!names.length) return { error: `"${ref}" names the folder, not a file` };
	if (names.some(name => /^\.(git|hg|svn)$/i.test(name))) return { error: `"${ref}" is inside a version-control folder` };
	for (const name of names) {
		const error = nameProblem(name);
		if (error) return { error };
	}
	return { rel: names.join('/') };
}
