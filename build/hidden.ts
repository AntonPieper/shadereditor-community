// hidden.md: one line for each shader that is taken off the site, "- id address-of-the-report" (the address
// may be missing). An id has no control character and no ":", so no id can hold a line break or an address.
import fs from 'node:fs';
import { readVersions, type Versions } from './versions.ts';

const LINE = /^\s*[-*+]\s+(\S.*?)(?:\s+(https:\/\/\S+))?\s*$/;

/** The hidden ids with the address of their report, or null. Everything that is no such line is text for people. */
export function parseHidden(text: string): Map<string, string | null> {
	const hidden = new Map<string, string | null>();
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const [, id, report] = LINE.exec(line) ?? [];
		if (id !== undefined) hidden.set(id, report ?? null);
	}
	return hidden;
}

export const readHidden = (file: string | undefined): Map<string, string | null> => parseHidden(file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

/** The ids that stay away: the hidden ones, and where a hidden one was renamed to. */
export const awayIds = (hidden: Map<string, unknown>, moved: Record<string, string>): Set<string> =>
	new Set([...hidden.keys(), ...[...hidden.keys()].flatMap(id => Object.hasOwn(moved, id) ? [moved[id] as string] : [])]);

/** The text with the line of `id` added (once) or taken away: the ids are compared whole. */
export function setHidden(text: string, id: string, report: string | null, on: boolean): string {
	const rest = text.split('\n').filter(line => LINE.exec(line.replace(/\r$/, ''))?.[1] !== id).join('\n');
	return on ? `${rest.replace(/\n*$/, rest ? '\n' : '')}- ${id}${report ? ` ${report}` : ''}\n` : rest;
}

const isKnown = ({ shaders, libraries }: Versions, id: string): boolean => Object.hasOwn(shaders, id) || Object.hasOwn(libraries, id);

/** Hides or shows the shader a report's title names, in the file; says what happened: hidden, shown, same (it was so) or unknown (no such shader, or no such line). The title is a stranger's. */
export function hide(on: boolean, title: string, report: string | null, file: string, versionsFile: string): 'hidden' | 'shown' | 'same' | 'unknown' {
	const id = title.startsWith('Report: ') ? title.slice(8).trim() : '';
	const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
	const isHidden = parseHidden(text).has(id);
	// Only an id of the list is written; a line that is there may always go.
	if (!id || !(on ? isKnown(readVersions(versionsFile), id) : isHidden)) return 'unknown';
	if (isHidden === on) return 'same';
	fs.writeFileSync(file, setHidden(text, id, /^https:\/\/\S+$/.test(report ?? '') ? report : null, on));
	return on ? 'hidden' : 'shown';
}
