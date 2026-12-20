'use strict';
// The README reader, a port of ShaderEditor's own (app/.../navigation/Readme.java, rules in
// docs/project-mode/NAVIGATION.md): the same lines, the same odd cases. The app uses it to order
// a folder; here it says which shaders an author lists. Nothing in a README is ever an error.
//
// Each line starting with "## " begins a section named by the rest of the line. Each list item
// ("- ", "* ", "+ ", "1. ") that begins with a link to an entry directly in the folder puts that
// entry into the section, in order; the text after the link, without a leading "-", "–", "—" or
// ":", is its line. Where nothing follows the link, the next line that is not empty gives the
// line when it is text (no heading, list item, link or code fence). Everything else is ignored:
// links to the web, to deeper paths, to files that are not there, images, text, other headings,
// and whatever a fenced code block shows. An entry linked twice counts where it is first linked.
//
// Java's \s and trim() are narrower than JavaScript's: a no-break space is no blank to the app.

/** How much of a README is read, in bytes (Readme.HEAD). */
const HEAD = 64 * 1024;

// Java's \s, spelled out.
const W = ' \\t\\n\\x0B\\f\\r';
// A list item that starts with a link. 1: text, 2: target, 3: what follows.
const ITEM = new RegExp(`^[${W}]*(?:[-*+]|\\d+[.)])[${W}]+\\[([^\\]]*)\\]\\([${W}]*(<[^>]*>|[^)${W}]*)(?:[${W}]+"[^"]*")?[${W}]*\\)(.*)$`);
// Any list item, with a link or not.
const ANY_ITEM = new RegExp(`^[${W}]*(?:[-*+]|\\d+[.)])(?:[${W}].*)?$`);
// Closing hashes of a heading, after a blank.
const CLOSING = new RegExp(`[${W}]+#+[${W}]*$`);

// Java's String.trim(): everything up to U+0020.
const javaTrim = s => s.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');

// The fence a line starts with, three or more backticks or tildes, or "".
function fence(line) {
	if (!line || (line[0] !== '`' && line[0] !== '~')) return '';
	let end = 0;
	while (end < line.length && line[end] === line[0]) end++;
	return end >= 3 ? line.slice(0, end) : '';
}

// The text after the link, without a leading dash or colon; null when nothing is left.
function rest(after) {
	let line = javaTrim(after);
	while (line && '-–—:'.includes(line[0])) line = javaTrim(line.slice(1));
	return line || null;
}

// The name of the entry target links to when it is directly in the folder, else null.
function entry(target, names) {
	if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
	else {
		try { target = decodeURIComponent(target.replace(/\+/g, '%2B')); } catch (e) { return null; }
	}
	if (target.startsWith('./')) target = target.slice(2);
	if (target.endsWith('/')) target = target.slice(0, -1);
	return target && !target.includes('/') && !target.includes(':') && !target.includes('#') && names.has(target) ? target : null;
}

/**
 * The sections of `text`, a folder's README, for the entries of the folder named `names` (a Set);
 * only sections that link an entry. Each entry is { entry, text, line }: the name of the entry
 * in the folder, the text of its link, and the line it is given (null for none).
 * Returns [{ heading (null before the first), entries }].
 */
function sections(text, names) {
	const sections = new Map();
	const linked = new Set();
	let heading = '', fenceOpen = null, waiting = null;
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const trimmed = javaTrim(line);
		if (waiting && trimmed) {
			// "- [Ink](Ink/)" with its line below it.
			if (!trimmed.startsWith('#') && !trimmed.startsWith('[') && !trimmed.startsWith('![') &&
				!trimmed.startsWith('```') && !trimmed.startsWith('~~~') && !ANY_ITEM.test(line)) {
				waiting.line = rest(trimmed);
				waiting = null;
				continue;
			}
			waiting = null;
		}
		if (fenceOpen !== null) {
			// Only a fence of the same character, at least as long and with nothing after it, closes the block.
			const f = fence(trimmed);
			if (f.length >= fenceOpen.length && f[0] === fenceOpen[0] && !javaTrim(trimmed.slice(f.length))) fenceOpen = null;
			continue;
		} else if (fence(trimmed)) {
			fenceOpen = fence(trimmed);
			continue;
		}
		if (line.startsWith('## ')) {
			// "## Start here ##": closing hashes are no part of it.
			heading = javaTrim(line.slice(3).replace(CLOSING, ''));
			continue;
		}
		const item = ITEM.exec(line);
		if (!item) continue;
		const name = entry(item[2], names);
		if (name === null || linked.has(name)) continue;
		linked.add(name);
		if (!sections.has(heading)) sections.set(heading, []);
		const e = { entry: name, text: item[1], line: rest(item[3]) };
		sections.get(heading).push(e);
		if (e.line === null) waiting = e;
	}
	return [...sections].map(([h, entries]) => ({ heading: h === '' ? null : h, entries }));
}

module.exports = { sections, HEAD, javaTrim };
