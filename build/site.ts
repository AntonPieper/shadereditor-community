// The folder of a site: the one that comes out (--out), and the one as it was (--previous), from which
// what did not change is taken over.
import fs from 'node:fs';
import path from 'node:path';
import type { Entry, Library, LibraryFile, ListPage } from '../format/site.ts';

export const listFile = (key: string, page: number): string => `lists/${key}-${page}.json`;

/** Where a library's file is: its address is made from the id alone. */
export const libraryFile = (id: string): string => `library/${id}.json`;

/** The files a library points to. */
export const filesOfLibrary = ({ zip, versions = {}, licenceText, picture, square }: Library): string[] => [zip.url, ...Object.values(versions).map(({ url }) => url), licenceText, ...picture ? [picture] : [], ...square ? [square] : []];

/** The files an entry points to. */
export function filesOf(entry: Pick<Entry, 'picture' | 'square' | 'run' | 'zip' | 'licenceText'>): string[] {
	const files = [entry.picture, entry.square, entry.zip.url, entry.licenceText];
	if (entry.run) files.push(entry.run);
	return files;
}

/** The site as it was; without a folder, one that has nothing. */
export class Previous {
	private readonly dir: string | null;
	private readonly lists = new Map<string, Entry[]>();

	constructor(dir: string | null) {
		this.dir = dir;
	}

	/** The entries of an author, in order; none when they cannot all be read. */
	entries(author: string): Entry[] {
		let entries = this.lists.get(author);
		if (!entries) {
			entries = this.readEntries(author);
			this.lists.set(author, entries);
		}
		return entries;
	}

	private readEntries(author: string): Entry[] {
		const entries: Entry[] = [];
		let pages = 1;
		for (let number = 1; number <= pages; number++) {
			const page = this.readPage(listFile(`by-${author}`, number));
			if (!page || !Array.isArray(page.shaders)) return [];
			pages = page.pages;
			entries.push(...page.shaders);
		}
		return entries;
	}

	/**
	 * The libraries of an author that have all their files, older versions aside: one that names an
	 * older ZIP which is not there ends the build when it is taken over, so that no version is lost unsaid.
	 */
	libraries(author: string): Library[] {
		const { dir } = this;
		const folder = path.join(dir ?? '', 'library', author);
		if (dir === null || !fs.existsSync(folder)) return [];
		return fs.readdirSync(folder).sort().map(name => (JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')) as LibraryFile).library)
			.filter(library => filesOfLibrary({ ...library, versions: {} }).every(rel => fs.existsSync(path.join(dir, rel))));
	}

	private readPage(rel: string): ListPage | null {
		if (!this.dir) return null;
		try {
			return JSON.parse(fs.readFileSync(path.join(this.dir, rel), 'utf8')) as ListPage;
		} catch {
			return null;
		}
	}

	/** Whether every file an entry points to is there. */
	isComplete(entry: Entry): boolean {
		const { dir } = this;
		// An entry of a build before `entry` was is built again.
		return dir !== null && typeof entry.entry === 'string' && filesOf(entry).every(rel => fs.existsSync(path.join(dir, rel)));
	}

	/** Whether a file it has holds exactly this. */
	holds(rel: string, text: string): boolean {
		return this.dir !== null && fs.readFileSync(path.join(this.dir, rel), 'utf8') === text;
	}

	copy(rel: string, to: string): void {
		if (!this.dir) throw new Error(`there is no previous site to take ${rel} from`);
		fs.copyFileSync(path.join(this.dir, rel), to);
	}
}

/** The site that comes out. */
export class Site {
	readonly dir: string;
	private readonly previous: Previous;

	constructor(dir: string, previous: Previous) {
		this.dir = dir;
		this.previous = previous;
		fs.mkdirSync(dir, { recursive: true });
	}

	write(rel: string, data: string | Buffer): void {
		fs.writeFileSync(this.placeFor(rel), data);
	}

	/** Take files over from the previous site, unless they are there already. */
	adopt(files: string[]): void {
		for (const rel of files) {
			const to = this.placeFor(rel);
			if (!fs.existsSync(to)) this.previous.copy(rel, to);
		}
	}

	private placeFor(rel: string): string {
		const file = path.join(this.dir, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		return file;
	}

	/** Delete the pictures, runs, ZIPs and licence texts that no entry and no library points to (what a failed author left behind). */
	prune(entries: Entry[], libraries: Library[]): void {
		const used = new Set([...entries.flatMap(filesOf), ...libraries.flatMap(filesOfLibrary)]);
		for (const folder of ['pictures', 'runs', 'zips', 'licences']) {
			const dir = path.join(this.dir, folder);
			if (!fs.existsSync(dir)) continue;
			for (const name of fs.readdirSync(dir)) {
				if (!used.has(`${folder}/${name}`)) fs.rmSync(path.join(dir, name), { force: true });
			}
		}
	}
}
