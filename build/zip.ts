// The ZIP a shader is shared as: exactly what the app's Import library takes (LibraryImport,
// LibraryArchive): the files under their paths, folders implied, UTF-8 names, no entry with a dot
// name, no two names that differ only by case, an end record that ends where the bytes end. The
// same files give the same bytes: sorted names, one fixed time, no extra fields.
import zlib from 'node:zlib';
import { nameProblem } from './names.ts';

/** Why the names of `paths` cannot be one library (the app's rule, Names): a sentence, or null. */
export function namesProblem(paths: string[]): string | null {
	/** The files and folders so far, by their names in lower case. */
	const files = new Map<string, string>();
	const folders = new Map<string, string>();
	for (const file of paths) {
		const names = file.split('/');
		for (const name of names) {
			const problem = nameProblem(name);
			if (problem) return `${file}: ${problem}`;
		}
		for (let depth = 1; depth < names.length; depth++) {
			const folder = names.slice(0, depth).join('/');
			const key = keyOf(folder);
			const sameFile = files.get(key);
			if (sameFile !== undefined) return `"${sameFile}" is a file and a folder`;
			const sameFolder = folders.get(key);
			if (sameFolder !== undefined && sameFolder.normalize('NFC') !== folder.normalize('NFC')) return differByCase(sameFolder, folder);
			folders.set(key, folder);
		}
		const key = keyOf(file);
		const same = files.get(key);
		if (same !== undefined && same !== file && same.normalize('NFC') === file.normalize('NFC')) return `two files are called "${file}", with its letters stored in two ways (Unicode NFC and NFD), which a phone cannot keep apart; rename one`;
		if (same !== undefined) return same === file ? `"${file}" is in it twice` : differByCase(same, file);
		if (folders.has(key)) return `"${file}" is a file and a folder`;
		files.set(key, file);
	}
	return null;
}

/** What two names share that are one on a phone. */
const keyOf = (name: string): string => name.normalize('NFC').toLowerCase();

const differByCase = (one: string, other: string): string => `"${one}" and "${other}" differ only by case, which a phone cannot keep apart`;

const VERSION = 20;
const UTF8_NAMES = 0x0800;
const STORED = 0;
const DEFLATED = 8;
const REGULAR_FILE = 0o100644 << 16 >>> 0;

/** The ZIP of `files`, by their paths, all dated `date` (YYYY-MM-DD) at midnight. */
export function makeZip(files: ReadonlyMap<string, Buffer>, date: string): Buffer {
	const day = dosDate(date);
	const entries: Buffer[] = [];
	const directory: Buffer[] = [];
	let offset = 0;
	for (const [path, data] of [...files].sort(([a], [b]) => a < b ? -1 : 1)) {
		const name = Buffer.from(path, 'utf8');
		const deflated = zlib.deflateRawSync(data, { level: 9 });
		const isSmaller = deflated.length < data.length;
		const body = isSmaller ? deflated : data;

		// What the header before the file and its line in the directory have in common.
		const common = Buffer.alloc(26);
		common.writeUInt16LE(VERSION, 0);
		common.writeUInt16LE(UTF8_NAMES, 2);
		common.writeUInt16LE(isSmaller ? DEFLATED : STORED, 4);
		common.writeUInt16LE(0, 6);   // the time
		common.writeUInt16LE(day, 8);
		common.writeUInt32LE(zlib.crc32(data), 10);
		common.writeUInt32LE(body.length, 14);
		common.writeUInt32LE(data.length, 18);
		common.writeUInt16LE(name.length, 22);

		const header = Buffer.concat([signature(0x04034b50), common]);
		entries.push(header, name, body);

		const madeBy = Buffer.alloc(2);
		madeBy.writeUInt16LE(VERSION);
		const where = Buffer.alloc(14);
		where.writeUInt32LE(REGULAR_FILE, 6);
		where.writeUInt32LE(offset, 10);
		directory.push(signature(0x02014b50), madeBy, common, where, name);

		offset += header.length + name.length + body.length;
	}
	const directoryBytes = Buffer.concat(directory);
	const end = Buffer.alloc(18);
	end.writeUInt16LE(files.size, 4);
	end.writeUInt16LE(files.size, 6);
	end.writeUInt32LE(directoryBytes.length, 8);
	end.writeUInt32LE(offset, 12);
	return Buffer.concat([...entries, directoryBytes, signature(0x06054b50), end]);
}

function signature(value: number): Buffer {
	const bytes = Buffer.alloc(4);
	bytes.writeUInt32LE(value);
	return bytes;
}

/** A day as a ZIP has it: years since 1980, month and day in one number. */
function dosDate(date: string): number {
	const [year = 1980, month = 1, day = 1] = date.split('-').map(Number);
	return ((Math.max(year, 1980) - 1980) << 9) | (month << 5) | day;
}
