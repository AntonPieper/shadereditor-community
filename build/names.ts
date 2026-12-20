// The names of files, by the app's rules for what its library holds (Naming).

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
/** Characters that change the direction of text or show nothing. */
const UNSEEN = /[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;
/** What no folder holds in a name, besides control characters and the "/" between names. */
const INVALID = /[\\":*?<>|]/;

/** Why one name of a path cannot be a name in the app's library; null when it can (Naming.check, the zip's rule). */
export function nameProblem(name: string): string | null {
	if (!name.trim()) return 'a name is empty';
	if (INVALID.test(name) || CONTROL.test(name)) return `"${name.replace(CONTROLS, '?')}" has a character that no folder holds in a name`;
	if (UNSEEN.test(name)) return `"${name}" has a character that changes the direction of text or shows nothing`;
	if (name.startsWith('.')) return `"${name}" starts with a dot; the app does not share such a file, so it would be missing`;
	if (Buffer.byteLength(name) > 255) return `"${name.slice(0, 30)}…" is longer than a name may be`;
	return null;
}

/** A name made from `title` that the app's library holds (Naming.stem): what no folder holds becomes "_", dots at the start and blanks at the ends go, 100 characters and 200 bytes at most. */
export function validName(title: string): string {
	const text = title.normalize('NFC').trim().replace(CONTROLS, '_').replace(/[\\/":*?<>|]/g, '_').replace(new RegExp(UNSEEN, 'g'), '_');
	const characters = [...text.trim().replace(/^\.+/, '').trim()].slice(0, 100);
	while (Buffer.byteLength(characters.join('')) > 200) characters.pop();
	return characters.join('').trim() || 'Shader';
}
