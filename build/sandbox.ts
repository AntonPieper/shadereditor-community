// Everything of an author's is read through here: a folder as a root that nothing leaves, and no
// symbolic link anywhere on the way. Paths are relative, with "/", and are the loader's to check.
import fs from 'node:fs';
import path from 'node:path';

export class Sandbox {
	readonly root: string;

	constructor(root: string) {
		this.root = path.resolve(root);
	}

	abs(rel: string): string {
		return rel ? path.join(this.root, ...rel.split('/')) : this.root;
	}

	/**
	 * What `rel` is; null when there is no such thing. A symbolic link on the way, at any component, or
	 * anything that is neither file nor folder, is a refusal: throws a sentence.
	 */
	kind(rel: string): 'file' | 'folder' | null {
		let at = this.root;
		let stat = fs.lstatSync(at);
		for (const part of rel ? rel.split('/') : []) {
			if (!stat.isDirectory()) return null;
			at = path.join(at, part);
			const next = lstatOrNull(at);
			if (!next) return null;
			if (next.isSymbolicLink()) throw new Error(`${rel} is, or lies below, a symbolic link; links are not followed`);
			stat = next;
		}
		if (stat.isFile()) return 'file';
		if (stat.isDirectory()) return 'folder';
		throw new Error(`${rel} is neither a file nor a folder`);
	}

	/** The path of `rel`, which is in NFC, as the folder spells it; null when there is no such thing. */
	find(rel: string): string | null {
		const names = rel.split('/');
		const found: string[] = [];
		for (const [depth, name] of names.entries()) {
			const folder = found.join('/');
			const spelled = this.spelled(folder, name);
			if (spelled === null) return null;
			found.push(spelled);
			// What is behind a link is not looked at: kind() refuses the path.
			if (lstatOrNull(this.abs(found.join('/')))?.isSymbolicLink()) return [...found, ...names.slice(depth + 1)].join('/');
		}
		return found.join('/');
	}

	/** Only a name that is not ASCII can be spelled in two ways. */
	private spelled(folder: string, name: string): string | null {
		if (!/[^\0-\x7f]/.test(name)) return lstatOrNull(path.join(this.abs(folder), name)) && name;
		if (this.kind(folder) !== 'folder') return null;
		const names = this.list(folder);
		return names.includes(name) ? name : names.find(listed => listed.normalize('NFC') === name) ?? null;
	}

	size(rel: string): number {
		return fs.lstatSync(this.abs(rel)).size;
	}

	/** The names in a folder, sorted. */
	list(rel: string): string[] {
		return fs.readdirSync(this.abs(rel)).sort();
	}

	/** The first `max` bytes of a file. Never follows a link. */
	bytes(rel: string, max = Infinity): Buffer {
		this.kind(rel);
		const file = fs.openSync(this.abs(rel), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
		try {
			const size = Math.min(fs.fstatSync(file).size, max);
			const bytes = Buffer.alloc(size);
			let got = 0;
			while (got < size) {
				const read = fs.readSync(file, bytes, got, size - got, got);
				if (!read) break;
				got += read;
			}
			return bytes.subarray(0, got);
		} finally {
			fs.closeSync(file);
		}
	}
}

function lstatOrNull(file: string): fs.Stats | null {
	try {
		return fs.lstatSync(file);
	} catch {
		return null;
	}
}
