// Subjects: the six folders of Explore in the app, which the author's heading names, and the folder each
// shader has in its subject (FORMAT.md, Subjects).
import type { Entry, Subject } from '../format/site.ts';
import { validName } from './names.ts';
import type { Versions } from './versions.ts';

/** In the order the app shows them. */
export const SUBJECTS: readonly Subject[] = ['wallpapers', 'touch-and-tilt', 'first-steps', 'patterns', '3d', 'simulations'];

/** The headings as the app writes them, to tell an author. */
export const HEADINGS = 'Wallpapers, Touch & tilt, First steps, Patterns, 3D, Simulations';

/** Words alone: case, "&" or "and" and the blanks between words do not count. */
const words = (text: string): string => text.toLowerCase().replaceAll('&', ' and ').split(/\s+/).filter(Boolean).join(' ');

/** The subject a heading names; null for any other heading, and for none. */
export const subjectOf = (heading: string | null): Subject | null => SUBJECTS.find(subject => subject.replaceAll('-', ' ') === words(heading ?? '')) ?? null;

const fold = (name: string): string => name.toLowerCase();
const before = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** The order of `name`: by the name of the folder, whatever the case, then its id. */
export const byFolder = (a: Pick<Entry, 'id' | 'folder'>, b: Pick<Entry, 'id' | 'folder'>): number => before(fold(a.folder), fold(b.folder)) || before(a.folder, b.folder) || before(a.id, b.id);

/**
 * Give every entry its folder, and remember it in its record. It is the name of the shader made valid; where
 * that is taken in its subject (those of no subject are one), of two the one listed first (`since`, then id) has it
 * and the other is "Rain by tomoko", "Rain by tomoko 2", … A shader keeps the folder it had while that is still one of
 * these for its name and nobody listed before it has it: it changes only when it must.
 */
export function assignFolders(entries: Entry[], { shaders }: Versions): void {
	const taken = new Map<Subject | null, Set<string>>();
	const listedFirst = entries.toSorted((a, b) => before(a.since, b.since) || before(a.id, b.id));
	for (const entry of listedFirst) {
		const used = taken.get(entry.subject) ?? new Set<string>();
		taken.set(entry.subject, used);
		const plain = validName(entry.name);
		const by = validName(`${plain} by ${entry.author}`);
		const option = (n: number): string => n === 0 ? plain : n === 1 ? by : `${by} ${n}`;
		const had = shaders[entry.id]?.folder;
		const isOneOfThem = had !== undefined && (had === plain || had === by || (had.startsWith(`${by} `) && /^\d+$/.test(had.slice(by.length + 1))));
		let n = 0;
		while (used.has(fold(option(n)))) n++;
		entry.folder = had !== undefined && isOneOfThem && !used.has(fold(had)) ? had : option(n);
		used.add(fold(entry.folder));
		const record = shaders[entry.id];
		if (record) record.folder = entry.folder;
	}
}
