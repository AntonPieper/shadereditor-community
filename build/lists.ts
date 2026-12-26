// The JSON of the site (FORMAT.md): index.json, lists/, search.json, all.json and moved-ids.json, one line for each shader.
import type { AllField, Entry, Group, Library, LibraryFile, ListedLibrary, MovedIds, SearchField } from '../format/site.ts';
import type { Picked } from './picks.ts';
import { libraryFile, listFile, type Site } from './site.ts';
import { byFolder, SUBJECTS } from './subjects.ts';
import { sorted } from './versions.ts';
import { namesOf } from './words.ts';

/** Entries on a page of a list. */
export const PAGE = 50;

/** After so many in a row of one author, the next entry of another author goes first. */
const IN_A_ROW = 3;

type Ranked = Pick<Entry, 'id' | 'author' | 'likes' | 'since' | 'changed'>;

/** Newest first; by `since`, then `changed`, then id. */
const byAge = (a: Ranked, b: Ranked): number => b.since.localeCompare(a.since) || b.changed.localeCompare(a.changed) || a.id.localeCompare(b.id);
const byLikes = (a: Ranked, b: Ranked): number => b.likes - a.likes || byAge(a, b);

/** The order of `new`: newest first, and no author fills a row while another one waits. */
export const newestFirst = <E extends Ranked>(entries: E[]): E[] => spread(entries.toSorted(byAge));
/** The order of `popular` and of the groups: by likes, then as `new`. */
export const popularFirst = <E extends Ranked>(entries: E[]): E[] => spread(entries.toSorted(byLikes));

function spread<E extends Ranked>(ordered: E[]): E[] {
	const waiting = [...ordered];
	const out: E[] = [];
	while (waiting.length) {
		const row = out.slice(-IN_A_ROW);
		const author = row[0]?.author;
		const isFull = row.length === IN_A_ROW && row.every(entry => entry.author === author);
		const another = isFull ? waiting.findIndex(entry => entry.author !== author) : 0;
		out.push(...waiting.splice(Math.max(another, 0), 1));
	}
	return out;
}

export interface SiteContents {
	/** In the order of authors.md and of each README. */
	entries: Entry[];
	libraries?: Library[];
	picks: Picked[];
	/** In the order they are shown. */
	groups: readonly Group[];
	moved: Record<string, string>;
	authors: string[];
	/** Where people add shaders and report one (Index); null when there is no such place. */
	add: string | null;
	report: string | null;
}

export function writeLists(site: Site, { entries: built, libraries: code = [], picks, groups, moved, authors, add, report }: SiteContents): void {
	// Wherever an entry is listed it says the old ids that lead to it, so a reader that keeps the whole list follows a rename without moved-ids.json.
	const was = new Map<string, string[]>();
	for (const [from, to] of Object.entries(sorted(moved))) was.set(to, [...was.get(to) ?? [], from]);
	const entries = built.map(entry => ({ ...entry, tags: entry.tags ?? [], was: was.get(entry.id) ?? [] }));
	const libraries = code.map(library => ({ ...library, was: was.get(library.id) ?? [] })).toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
	for (const library of libraries) {
		const file: LibraryFile = { version: 1, library };
		site.write(libraryFile(library.id), `${JSON.stringify(file)}\n`);
	}
	const orders: [string, (some: Entry[]) => Entry[]][] = [['new', newestFirst], ['popular', popularFirst], ['name', some => some.toSorted(byFolder)]];
	for (const [order, sort] of orders) writeList(site, order, sort(entries));
	// Every subject has its first page, empty or not.
	for (const subject of SUBJECTS) for (const [order, sort] of orders) writeList(site, `in-${subject}-${order}`, sort(entries.filter(entry => entry.subject === subject)), true);
	for (const group of groups) writeList(site, group, popularFirst(inGroup(entries, group)));
	for (const author of authors) writeList(site, `by-${author}`, entries.filter(entry => entry.author === author));
	site.write('index.json', indexJson({ entries, picks, groups, add, report }));
	site.write('search.json', searchJson(entries));
	site.write('all.json', allJson(entries, libraries.map(({ id, line, author, was, square }) => ({ id, line, author, was, square }))));
	const movedIds: MovedIds = { version: 1, moved: sorted(moved) };
	site.write('moved-ids.json', `${JSON.stringify(movedIds, null, 1)}\n`);
}

const inGroup = (entries: Entry[], group: Group): Entry[] => entries.filter(entry => entry.groups.includes(group));

/** An array with a line for each element. */
const lines = (elements: unknown[]): string => `[\n${elements.map(element => JSON.stringify(element)).join(',\n')}\n]`;

function writeList(site: Site, key: string, entries: Entry[], isFirstPageNeeded = false): void {
	const pages = Math.max(Math.ceil(entries.length / PAGE), isFirstPageNeeded ? 1 : 0);
	for (let page = 1; page <= pages; page++) {
		const shaders = entries.slice((page - 1) * PAGE, page * PAGE);
		site.write(listFile(key, page), `{"list":${JSON.stringify(key)},"page":${page},"pages":${pages},"total":${entries.length},"shaders":${lines(shaders)}}\n`);
	}
}

function indexJson({ entries, picks, groups, add, report }: Pick<SiteContents, 'entries' | 'picks' | 'groups' | 'add' | 'report'>): string {
	const authors = new Set(entries.map(entry => entry.author)).size;
	const counts = Object.fromEntries(groups.map(group => [group, inGroup(entries, group).length]));
	const byId = new Map(entries.map(entry => [entry.id, entry]));
	const sections: string[] = [];
	for (const { heading, ids } of picks) {
		const shaders = ids.map(id => byId.get(id)).filter(entry => entry !== undefined);
		if (shaders.length) sections.push(`{"heading":${JSON.stringify(heading)},"shaders":${lines(shaders)}}`);
	}
	return [
		`{"version":1,"moved":null,"shaders":${entries.length},"authors":${authors},"page":${PAGE},`,
		`"add":${JSON.stringify(add)},"report":${JSON.stringify(report)},`,
		`"groups":${JSON.stringify(counts)},`,
		`"subjects":${JSON.stringify(Object.fromEntries(SUBJECTS.map(subject => [subject, entries.filter(entry => entry.subject === subject).length])))},`,
		`"picks":[\n${sections.join(',\n')}\n]}`,
		'',
	].join('\n');
}

function searchJson(entries: Entry[]): string {
	const fields: SearchField[] = ['id', 'name', 'line', 'author', 'square', 'subject', 'folder', 'groups', 'tags'];
	const rows = entries.toSorted((a, b) => a.id.localeCompare(b.id)).map(entry => fields.map(field => entry[field]));
	return table(fields, rows, `,"words":${JSON.stringify(namesOf(entries.flatMap(entry => entry.tags ?? [])))}`);
}

/** What a reader needs that keeps the whole list and orders it itself. */
function allJson(entries: Entry[], libraries: ListedLibrary[]): string {
	const fields: AllField[] = ['id', 'name', 'line', 'author', 'subject', 'folder', 'picture', 'zip', 'bytes', 'sha256', 'likes', 'since', 'changed', 'licence', 'repository', 'commit', 'was', 'talk', 'entry', 'tags'];
	const rows = newestFirst(entries).map(({ zip, ...entry }) => {
		const cells = { ...entry, zip: zip.url, bytes: zip.bytes, sha256: zip.sha256 };
		return fields.map(field => cells[field]);
	});
	return table(fields, rows, `,"libraries":${lines(libraries)}`);
}

const table = (fields: string[], rows: unknown[][], more = ''): string => `{"version":1,"fields":${JSON.stringify(fields)},"shaders":${lines(rows)}${more}}\n`;
