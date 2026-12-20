'use strict';
// The ZIP a shader is shared as: exactly what the app's Import library takes (LibraryImport,
// LibraryArchive): the files under their paths, folders implied, UTF-8 names, no entry with a dot
// name, no two names that differ only by case, an end record that ends where the bytes end. The
// same files give the same bytes: sorted names, one fixed time, no extra fields.
const zlib = require('zlib');
const { nameProblem } = require('./project');

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Why the names of `paths` cannot be one library (the app's rule, Names): a sentence, or null. */
function namesProblem(paths) {
	const files = new Map(), folders = new Map();
	for (const p of paths) {
		const parts = p.split('/');
		for (const part of parts) { const bad = nameProblem(part); if (bad) return `${p}: ${bad}`; }
		for (let i = 1; i < parts.length; i++) {
			const dir = parts.slice(0, i).join('/'), k = dir.toLowerCase();
			if (files.has(k)) return `"${files.get(k)}" is a file and a folder`;
			if (folders.has(k) && folders.get(k) !== dir) return `"${folders.get(k)}" and "${dir}" differ only by case, which a phone cannot keep apart`;
			folders.set(k, dir);
		}
		const k = p.toLowerCase();
		if (files.has(k)) return files.get(k) === p ? `"${p}" is in it twice` : `"${files.get(k)}" and "${p}" differ only by case, which a phone cannot keep apart`;
		if (folders.has(k)) return `"${p}" is a file and a folder`;
		files.set(k, p);
	}
	return null;
}

const dos = (iso) => {   // 'YYYY-MM-DD' -> [time, date] of a ZIP, at 00:00:00
	const [y, m, d] = iso.split('-').map(Number);
	return [0, ((Math.max(y, 1980) - 1980) << 9) | (m << 5) | d];
};

/** @param files Map path -> Buffer; @param date 'YYYY-MM-DD'. Returns a Buffer. */
function makeZip(files, date) {
	const [dt, dd] = dos(date), parts = [], central = [];
	let offset = 0;
	for (const name of [...files.keys()].sort()) {
		const data = files.get(name), n = Buffer.from(name, 'utf8'), crc = crc32(data);
		const packed = zlib.deflateRawSync(data, { level: 9 }), stored = packed.length >= data.length;
		const body = stored ? data : packed, method = stored ? 0 : 8;
		const h = Buffer.alloc(30);
		h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(method, 8);
		h.writeUInt16LE(dt, 10); h.writeUInt16LE(dd, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18);
		h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28);
		parts.push(h, n, body);
		const c = Buffer.alloc(46);
		c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10);
		c.writeUInt16LE(dt, 12); c.writeUInt16LE(dd, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24);
		c.writeUInt16LE(n.length, 28); c.writeUInt32LE(0o100644 << 16 >>> 0, 38); c.writeUInt32LE(offset, 42);
		central.push(c, n);
		offset += 30 + n.length + body.length;
	}
	const cd = Buffer.concat(central), end = Buffer.alloc(22), count = files.size;
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
	end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
	return Buffer.concat([...parts, cd, end]);
}

module.exports = { makeZip, namesProblem, crc32 };
