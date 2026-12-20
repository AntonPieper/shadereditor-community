// The README reader, a port of ShaderEditor's own (app/.../navigation/Readme.java, rules in
// docs/project-mode/NAVIGATION.md): the same lines, the same odd cases. The app uses it to order
// a folder; here it says which shaders an author lists. Nothing in a README is ever an error.
//
// Each line starting with "## " begins a section named by the rest of the line. Each list item
// ("- ", "* ", "+ ", "1. ") that begins with a link to an entry directly in the folder puts that
// entry into the section, in order; the text after the link, without a leading "-", "–", "—" or
// ":", is its line. Where nothing follows the link, the next line that is not empty gives the
// line when it is text (no heading, list item, link or code fence). Everything else is ignored:
// links to the web, to deeper paths (but "Folder/main.frag" is the folder's shader, as "Folder/" is), to files that are not there, images, text, other headings,
// and whatever a fenced code block shows. An entry linked twice counts where it is first linked.
//
// Java's \s and trim() are narrower than JavaScript's: a no-break space is no blank to the app.

/** How much of a README is read, in bytes (Readme.HEAD). */
export const HEAD = 64 * 1024;

/** Java's \s, spelled out. */
const BLANK = ' \\t\\n\\x0B\\f\\r';
const MARK = `^[${BLANK}]*(?:[-*+]|\\d+[.)])`;
/** A list item that starts with a link: its text, its target (perhaps with a title after it), and what follows. */
const LINK_ITEM = new RegExp(`${MARK}[${BLANK}]+\\[([^\\]]*)\\]\\([${BLANK}]*(<[^>]*>|[^)${BLANK}]*)(?:[${BLANK}]+"[^"]*")?[${BLANK}]*\\)(.*)$`);
const ANY_ITEM = new RegExp(`${MARK}(?:[${BLANK}].*)?$`);
/** "## Start here ##": closing hashes are no part of the heading. */
const CLOSING_HASHES = new RegExp(`[${BLANK}]+#+[${BLANK}]*$`);

/** Java's String.trim(): everything up to U+0020. */
const javaTrim = (text: string): string => text.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');

/** The fence a line starts with, three or more backticks or tildes; null when there is none. */
const fenceOf = (line: string): string | null => /^(?:`{3,}|~{3,})/.exec(line)?.[0] ?? null;

/** Only a fence of the same character, at least as long and with nothing after it, closes a block. */
function closes(open: string, line: string): boolean {
	const fence = fenceOf(line);
	return fence !== null && fence.startsWith(open) && !javaTrim(line.slice(fence.length));
}

/** The text after the link, without leading dashes or colons; null when nothing is left. */
function lineAfter(link: string): string | null {
	let line = javaTrim(link);
	while (/^[-–—:]/.test(line)) line = javaTrim(line.slice(1));
	return line || null;
}

/** Whether a line is text that can be the line of the entry above it. */
const isText = (line: string): boolean => !ANY_ITEM.test(line) && !/^(?:#|\[|!\[|```|~~~)/.test(javaTrim(line));

/** The name of the entry a link leads to when it is directly in the folder, else null. */
function entryNamed(target: string, names: ReadonlySet<string>): string | null {
	let name = target;
	if (target.startsWith('<') && target.endsWith('>')) {
		name = target.slice(1, -1);
	} else {
		try {
			name = decodeURIComponent(target);
		} catch {
			return null;
		}
	}
	if (name.startsWith('./')) name = name.slice(2);
	if (name.endsWith('/')) name = name.slice(0, -1);
	// "Ink/main.frag" is the shader of the folder "Ink", as "Ink/" is.
	if (name.endsWith('/main.frag')) name = name.slice(0, -'/main.frag'.length);
	return !/[/:#]/.test(name) && names.has(name) ? name : null;
}

export interface ReadmeEntry {
	/** Its name in the folder. */
	entry: string;
	/** The text of its link. */
	text: string;
	line: string | null;
}

export interface ReadmeSection {
	/** null before the first. */
	heading: string | null;
	entries: ReadmeEntry[];
}

/** The sections of `text`, the README of a folder whose entries are `names`; only sections that link an entry. */
export function sections(text: string, names: ReadonlySet<string>): ReadmeSection[] {
	const found = new Map<string, ReadmeEntry[]>();
	const linked = new Set<string>();
	let heading = '';
	let openFence: string | null = null;
	/** "- [Ink](Ink/)", whose line may stand below it. */
	let waiting: ReadmeEntry | null = null;
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const trimmed = javaTrim(line);
		if (waiting && trimmed) {
			const above = waiting;
			waiting = null;
			if (isText(line)) {
				above.line = lineAfter(trimmed);
				continue;
			}
		}
		if (openFence !== null) {
			if (closes(openFence, trimmed)) openFence = null;
			continue;
		}
		openFence = fenceOf(trimmed);
		if (openFence !== null) continue;
		if (line.startsWith('## ')) {
			heading = javaTrim(line.slice(3).replace(CLOSING_HASHES, ''));
			continue;
		}
		const [, name = '', target = '', after = ''] = LINK_ITEM.exec(line) ?? [];
		const entry = entryNamed(target, names);
		if (entry === null || linked.has(entry)) continue;
		linked.add(entry);
		const item = { entry, text: name, line: lineAfter(after) };
		const section = found.get(heading);
		if (section) section.push(item);
		else found.set(heading, [item]);
		if (item.line === null) waiting = item;
	}
	return [...found].map(([name, entries]) => ({ heading: name || null, entries }));
}
