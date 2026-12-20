'use strict';
// Everything of an author's is read through here: a folder as a root that nothing leaves, and no
// symbolic link anywhere on the way. Paths are relative, with "/", and are the loader's to check.
const fs = require('fs');
const path = require('path');

class Sandbox {
	/** @param root absolute path of the folder */
	constructor(root) { this.root = path.resolve(root); }

	abs(rel) { return rel ? path.join(this.root, ...rel.split('/')) : this.root; }

	/**
	 * What `rel` is: 'file', 'folder' or null (absent). A symbolic link on the way, at any
	 * component, or anything that is neither file nor folder, is a refusal: throws a sentence.
	 */
	kind(rel) {
		let at = this.root, st = null;
		const parts = rel ? rel.split('/') : [];
		for (let i = 0; i < parts.length; i++) {
			if (st && !st.isDirectory()) return null;
			at = path.join(at, parts[i]);
			try { st = fs.lstatSync(at); } catch (e) { return null; }
			if (st.isSymbolicLink()) throw new Error(`${rel} is, or lies below, a symbolic link; links are not followed`);
		}
		st = st || fs.lstatSync(at);
		if (st.isFile()) return 'file';
		if (st.isDirectory()) return 'folder';
		throw new Error(`${rel} is neither a file nor a folder`);
	}

	size(rel) { return fs.lstatSync(this.abs(rel)).size; }

	/** The names in a folder, sorted. */
	list(rel) { return fs.readdirSync(this.abs(rel)).sort(); }

	/** The first `max` bytes of a file (all by default), as a Buffer. Never follows a link. */
	bytes(rel, max = Infinity) {
		this.kind(rel);
		const fd = fs.openSync(this.abs(rel), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
		try {
			const size = Math.min(fs.fstatSync(fd).size, max);
			const b = Buffer.alloc(size);
			let got = 0;
			while (got < size) { const n = fs.readSync(fd, b, got, size - got, got); if (!n) break; got += n; }
			return b.subarray(0, got);
		} finally { fs.closeSync(fd); }
	}
}

module.exports = { Sandbox };
