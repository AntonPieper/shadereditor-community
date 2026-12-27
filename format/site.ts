// The files of the site, as the build writes them and the gallery reads them. What every field means is in FORMAT.md.

export type Group = 'touch' | 'tilt' | 'sound' | 'camera' | 'clock' | 'phone' | 'multipass' | 'wallpaper';

/** The folders of Explore in the app, in the order it shows them; the heading of a README says which. */
export type Subject = 'wallpapers' | 'touch-and-tilt' | 'first-steps' | 'patterns' | '3d' | 'simulations';

/** A day, YYYY-MM-DD, in UTC. */
export type Day = string;

/** What hangs on the id of a shader, whoever built its entry. */
export interface Standing {
	likes: number;
	dislikes: number;
	comments: number;
	opens: number;
	/** Where people like and comment; null until there is such a place. */
	talk: string | null;
	since: Day;
	changed: Day;
}

/** A shader, as every list shows it. Addresses are relative to the top of the site. */
export interface Entry extends Standing {
	id: string;
	name: string;
	/** One sentence, or nothing. */
	line: string;
	author: string;
	repository: string;
	commit: string;
	/** The file that runs, at `commit`, in the author's repository; null where the host's form of an address is not known. */
	code: string | null;
	/** The path of the file that runs in the ZIP, which is its path in the author's folder. */
	entry: string;
	licence: string;
	licenceText: string;
	groups: Group[];
	/** The words the search finds it by: its author's `#words`, then what its code says (FORMAT.md, Tags). */
	tags?: string[];
	/** The folder of Explore the shader is in; null where its heading is none of them. */
	subject: Subject | null;
	/** The name of its folder in the app: unique in its subject (among those of no subject, too), whatever the case. */
	folder: string;
	passes: number;
	picture: string;
	square: string;
	/** null for a shader that was last built before there were such files. */
	run: string | null;
	zip: { url: string; bytes: number; sha256: string };
	/** The old ids that lead to it, as in moved-ids.json, sorted; written wherever it is listed. */
	was?: string[];
}

/** Code that others include (library/<author>/<name>.json). Addresses are relative to the top of the site. */
export interface Library {
	id: string;
	/** The folder it has in `lib/`. */
	name: string;
	line: string;
	author: string;
	repository: string;
	commit: string;
	licence: string;
	licenceText: string;
	/** From 1, one higher whenever its files change. */
	version: number;
	zip: { url: string; bytes: number; sha256: string };
	/** The ZIPs of older versions that the site still has, by their numbers; missing when it has none. */
	versions?: Record<string, Library['zip']>;
	/** The published libraries it needs, as its manifest names them: folder in `lib/` to `author/name@version`. */
	libraries: Record<string, string>;
	since: Day;
	changed: Day;
	was?: string[];
	/** The demo's path in the ZIP, `<name>/main.frag`; only where it passed the checks a shader passes, with its pictures. */
	demo?: string;
	picture?: string;
	square?: string;
}

/** library/<author>/<name>.json */
export interface LibraryFile {
	version: 1;
	library: Library;
}

export interface Pick {
	heading: string;
	shaders: Entry[];
}

/** index.json */
export interface Index {
	version: 1;
	/** The address of the site that takes over from this one. */
	moved: string | null;
	/** The page that says how to add shaders of one's own. */
	add: string | null;
	/** Where to report a shader, with `{id}` in place of its id. */
	report: string | null;
	shaders: number;
	authors: number;
	/** Entries on a page of a list. */
	page: number;
	groups: Record<Group, number>;
	subjects: Record<Subject, number>;
	picks: Pick[];
}

/** A file of lists/ */
export interface ListPage {
	list: string;
	page: number;
	pages: number;
	total: number;
	shaders: Entry[];
}

export type SearchField = 'id' | 'name' | 'line' | 'author' | 'square' | 'subject' | 'folder' | 'groups' | 'tags';

/** search.json: a row for each shader, its cells in the order of `fields`. */
export interface SearchFile {
	version: 1;
	fields: SearchField[];
	shaders: (string | string[] | null)[][];
	/** The names of the tags the app's table knows, in English, German, Russian, Ukrainian and both Chinese. */
	words?: Record<string, string[]>;
}

export type AllField = 'id' | 'name' | 'line' | 'author' | 'subject' | 'folder' | 'picture' | 'zip' | 'bytes' | 'sha256' | 'likes' | 'since' | 'changed' | 'licence' | 'repository' | 'commit' | 'was' | 'talk' | 'entry' | 'tags';

/** A library in all.json. */
export interface ListedLibrary {
	id: string;
	line: string;
	author: string;
	was: string[];
	/** As in library/<id>.json; none for a library without a demo. */
	square?: string;
}

/** all.json: a row for each shader, in the order of `new`, its cells in the order of `fields`. */
export interface AllFile {
	version: 1;
	fields: AllField[];
	shaders: (string | number | null)[][];
	/** By name; what more there is to know of one is in its own file. */
	libraries: ListedLibrary[];
}

/** moved-ids.json: old id to new id. */
export interface MovedIds {
	version: 1;
	moved: Record<string, string>;
}
