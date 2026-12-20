// Text from strangers: names, sentences and paths go into JSON, then into a page and an app.
// They carry no HTML, no control or direction characters, and have a length limit.
// Anything else is the page's to escape; here it is only refused, with a sentence the author understands.

/** Also tab and newline: these are one-line texts. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u;
/** Can reorder what is read. */
const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
/** Takes room, shows nothing. (ZWJ and ZWNJ stay: scripts and emoji need them.) */
const INVISIBLE = /[\u00ad\u200b\u2060-\u2064\ufeff]/;

function quote(text: string): string {
	const short = text.length > 40 ? `${text.slice(0, 40)}…` : text;
	return JSON.stringify(short).replace(/[\u0000-\u001f]/g, '?');
}

/** Why `text` cannot be used as `what` ("the name", "the sentence", "the path"), or null. `max` counts characters. */
export function textProblem(text: string, what: string, max: number): string | null {
	if (!text.trim()) return `${what} is empty`;
	if (CONTROL.test(text)) return `${what} has a control character`;
	if (DIRECTION.test(text)) return `${what} has a character that changes the direction of text`;
	if (INVISIBLE.test(text)) return `${what} has a character that shows nothing`;
	if (/[<>]/.test(text)) return `${what} has "<" or ">", and no HTML is allowed: ${quote(text)}`;
	const length = [...text].length;
	if (length > max) return `${what} is ${length} characters long; at most ${max}`;
	return null;
}

/** The text on one line as the site shows it: NFC, blanks collapsed. */
export function tidy(text: string): string {
	return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

const UNLOGGABLE = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u00ad\u200b\u2060-\u2064\ufeff]/gu;

/**
 * `text` as one log line: no control, direction or invisible characters, and never a line GitHub reads as a
 * command, which is one that begins with "::" or "##[".
 */
export function oneLine(text: string): string {
	const line = text.replace(UNLOGGABLE, '?').trimStart();
	return /^(::|##\[)/.test(line) ? `| ${line}` : line;
}

/** What went wrong, in the words of whatever was thrown. */
export function messageOf(thrown: unknown): string {
	return thrown instanceof Error ? thrown.message : String(thrown);
}

export function firstLine(text: string): string {
	return text.split('\n', 1)[0] ?? '';
}
