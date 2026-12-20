'use strict';
// Text from strangers: names, sentences and paths go into JSON, then into a page and an app.
// They carry no HTML, no control or direction characters, and have a length limit.
// Anything else is the page's to escape; here it is only refused, with a sentence the author understands.

const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u;                       // also tab and newline: these are one-line texts
const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;   // can reorder what is read
const INVISIBLE = /[\u00ad\u200b\u2060-\u2064\ufeff]/;                 // takes room, shows nothing (ZWJ and ZWNJ stay: scripts and emoji need them)

const show = s => JSON.stringify(s.length > 40 ? s.slice(0, 40) + '…' : s).replace(/[\u0000-\u001f]/g, '?');

/** Why `text` cannot be used as `what` ("the name", "the sentence", "the path"), or null. `max` counts characters. */
function problem(text, what, max) {
	if (!text.trim()) return `${what} is empty`;
	if (CONTROL.test(text)) return `${what} has a control character`;
	if (DIRECTION.test(text)) return `${what} has a character that changes the direction of text`;
	if (INVISIBLE.test(text)) return `${what} has a character that shows nothing`;
	if (/[<>]/.test(text)) return `${what} has "<" or ">", and no HTML is allowed: ${show(text)}`;
	const n = [...text].length;
	if (n > max) return `${what} is ${n} characters long; at most ${max}`;
	return null;
}

/** The text on one line as the site shows it: NFC, blanks collapsed. */
const tidy = s => s.normalize('NFC').replace(/\s+/g, ' ').trim();

// What a log line may not hold: it is read by people and by GitHub, which takes a line that begins with
// "::" or "##[" for a command.
const UNLOGGABLE = /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u00ad\u200b\u2060-\u2064\ufeff]/gu;

/** `text` as one log line: no control, direction or invisible characters, and never a line GitHub reads as a command. */
function oneLine(text) {
	const line = String(text).replace(UNLOGGABLE, '?').trimStart();
	return /^(::|##\[)/.test(line) ? '| ' + line : line;
}

module.exports = { problem, tidy, show, oneLine };
