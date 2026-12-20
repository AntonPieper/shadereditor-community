'use strict';
// The licence of a shader is the nearest LICENSE upwards from the folder of the file that runs, up
// to the root of the repository. Its SPDX name is told from its text when it is a well-known one;
// else it is "other", and the text is there to read.
const crypto = require('crypto');

const FILE = /^(licen[sc]e|copying|unlicense)(\.(md|txt|markdown))?$/i;
const MOST = 256 * 1024;   // a licence is text; GPL's is 35 KB

const ID = [
	['CC0-1.0', t => /cc0 1\.0 universal|creative commons zero/.test(t)],
	['Unlicense', t => /this is free and unencumbered software released into the public domain/.test(t)],
	['Apache-2.0', t => /apache license/.test(t) && /version 2\.0/.test(t)],
	['MPL-2.0', t => /mozilla public license,? version 2\.0/.test(t)],
	['AGPL-3.0', t => /gnu affero general public license/.test(t) && /version 3/.test(t)],
	['LGPL-3.0', t => /gnu lesser general public license/.test(t) && /version 3/.test(t)],
	['LGPL-2.1', t => /gnu lesser general public license/.test(t) && /version 2\.1/.test(t)],
	['GPL-3.0', t => /gnu general public license/.test(t) && /version 3/.test(t)],
	['GPL-2.0', t => /gnu general public license/.test(t) && /version 2/.test(t)],
	['BSL-1.0', t => /boost software license/.test(t)],
	['Zlib', t => /altered source versions must be plainly marked/.test(t)],
	['WTFPL', t => /do what the fuck you want to/.test(t)],
	['ISC', t => /permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice/.test(t)],
	['0BSD', t => /permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee is hereby granted\./.test(t)],
	['MIT', t => /permission is hereby granted, free of charge, to any person obtaining a copy/.test(t) && /the above copyright notice and this permission notice shall be included/.test(t)],
	['MIT-0', t => /permission is hereby granted, free of charge, to any person obtaining a copy/.test(t)],
	['BSD-3-Clause', t => /redistribution and use in source and binary forms/.test(t) && /neither the name of/.test(t)],
	['BSD-2-Clause', t => /redistribution and use in source and binary forms/.test(t)],
	['CC', t => {
		const m = /creative commons (attribution)?(?:[ -]noncommercial)?(?:[ -]sharealike)? ?(\d\.\d)/.exec(t);
		if (!m || !/creative commons/.test(t)) return false;
		const nc = /attribution[ -]noncommercial/.test(t), sa = /sharealike/.test(t);
		return `CC-BY${nc ? '-NC' : ''}${sa ? '-SA' : ''}-${m[2]}`;
	}],
];

/** The SPDX name of a licence text, or "other". */
function identify(text) {
	const t = text.toLowerCase().replace(/\s+/g, ' ');
	for (const [id, test] of ID) { const r = test(t); if (r) return id === 'CC' ? r : id; }
	return 'other';
}

/**
 * The licence for the file `rel` of a sandbox: { rel, text, spdx, sha } of the nearest licence file at or
 * above its folder; { problem } when there is none or it is not a licence.
 */
function findLicence(sandbox, rel) {
	const dirs = rel.split('/').slice(0, -1);
	for (let n = dirs.length; n >= 0; n--) {
		const dir = dirs.slice(0, n).join('/');
		let names;
		try { names = sandbox.list(dir).filter(x => FILE.test(x)); } catch (e) { continue; }
		for (const name of names) {
			const at = dir ? `${dir}/${name}` : name;
			let kind;
			try { kind = sandbox.kind(at); } catch (e) { return { problem: e.message }; }
			if (kind !== 'file') continue;
			if (sandbox.size(at) > MOST) return { problem: `${at} is larger than ${MOST >> 10} KiB; it is no licence` };
			let text;
			try { text = new TextDecoder('utf-8', { fatal: true }).decode(sandbox.bytes(at)); } catch (e) { return { problem: `${at} is not text` }; }
			if (text.replace(/\s/g, '').length < 20) return { problem: `${at} is empty or too short to be a licence` };
			return { rel: at, text, spdx: identify(text), sha: crypto.createHash('sha256').update(text).digest('hex') };
		}
	}
	return { problem: 'there is no LICENSE file in its folder or above it, up to the top of the repository' };
}

module.exports = { findLicence, identify };
