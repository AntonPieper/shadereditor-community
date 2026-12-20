// The licence of a shader is the nearest LICENSE upwards from the folder of the file that runs, up
// to the root of the repository. Its SPDX name is told from its text when it is a well-known one;
// else it is "other", and the text is there to read.
import crypto from 'node:crypto';
import type { Sandbox } from './sandbox.ts';
import { messageOf } from './text.ts';

const FILE = /^(licen[sc]e|copying|unlicense)(\.(md|txt|markdown))?$/i;
const NOTICE = /^(third-party|notice)(\.(md|txt))?$/i;
/** A licence is text; GPL's is 35 KB. */
const MOST_BYTES = 256 * 1024;

const GRANT = 'permission is hereby granted, free of charge, to any person obtaining a copy';
const ISC_GRANT = 'permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted';
const BSD = 'redistribution and use in source and binary forms';

/** A licence is the first of these whose every phrase is in the text. The text is in lower case, its blanks collapsed. */
const PHRASES: [spdx: string, ...phrases: (string | RegExp)[]][] = [
	['CC0-1.0', /cc0 1\.0 universal|creative commons zero/],
	['Unlicense', 'this is free and unencumbered software released into the public domain'],
	['Apache-2.0', 'apache license', 'version 2.0'],
	['MPL-2.0', /mozilla public license,? version 2\.0/],
	['AGPL-3.0', 'gnu affero general public license', 'version 3'],
	['LGPL-3.0', 'gnu lesser general public license', 'version 3'],
	['LGPL-2.1', 'gnu lesser general public license', 'version 2.1'],
	['GPL-3.0', 'gnu general public license', 'version 3'],
	['GPL-2.0', 'gnu general public license', 'version 2'],
	['BSL-1.0', 'boost software license'],
	['Zlib', 'altered source versions must be plainly marked'],
	['WTFPL', 'do what the fuck you want to'],
	['ISC', `${ISC_GRANT}, provided that the above copyright notice`],
	['0BSD', `${ISC_GRANT}.`],
	['MIT', GRANT, 'the above copyright notice and this permission notice shall be included'],
	['MIT-0', GRANT],
	['BSD-3-Clause', BSD, 'neither the name of'],
	['BSD-2-Clause', BSD],
];

/** The SPDX name of a licence text, or "other". */
export function identify(text: string): string {
	const plain = text.toLowerCase().replace(/\s+/g, ' ');
	const isIn = (phrase: string | RegExp): boolean => typeof phrase === 'string' ? plain.includes(phrase) : phrase.test(plain);
	for (const [spdx, ...phrases] of PHRASES) if (phrases.every(isIn)) return spdx;
	return creativeCommons(plain) ?? 'other';
}

function creativeCommons(plain: string): string | null {
	const version = /creative commons (?:attribution)?(?:[ -]noncommercial)?(?:[ -]sharealike)? ?(\d\.\d)/.exec(plain)?.[1];
	if (!version) return null;
	const nonCommercial = /attribution[ -]noncommercial/.test(plain) ? '-NC' : '';
	const shareAlike = plain.includes('sharealike') ? '-SA' : '';
	return `CC-BY${nonCommercial}${shareAlike}-${version}`;
}

export interface Licence {
	/** The folder (from the top of the repository, '' for the top) of the file the text is from. */
	folder: string;
	text: string;
	spdx: string;
	/** Of the text. */
	sha256: string;
}

/** The nearest licence file at or above the folder of the file `rel`; or why there is none, or why it is no licence. */
export function findLicence(sandbox: Sandbox, rel: string): Licence | { problem: string } {
	const folders = rel.split('/').slice(0, -1);
	for (let depth = folders.length; depth >= 0; depth--) {
		const folder = folders.slice(0, depth).join('/');
		for (const name of licencesIn(sandbox, folder)) {
			const file = folder ? `${folder}/${name}` : name;
			let kind: ReturnType<Sandbox['kind']>;
			try {
				kind = sandbox.kind(file);
			} catch (thrown) {
				return { problem: messageOf(thrown) };
			}
			if (kind === 'file') return readLicence(sandbox, file, folder);
		}
	}
	return { problem: 'there is no LICENSE file in its folder or above it, up to the top of the repository' };
}

function licencesIn(sandbox: Sandbox, folder: string): string[] {
	try {
		return sandbox.list(folder).filter(name => FILE.test(name));
	} catch {
		return [];
	}
}

function readLicence(sandbox: Sandbox, file: string, folder: string): Licence | { problem: string } {
	if (sandbox.size(file) > MOST_BYTES) return { problem: `${file} is larger than ${MOST_BYTES >> 10} KiB; it is no licence` };
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(sandbox.bytes(file));
	} catch {
		return { problem: `${file} is not text` };
	}
	if (text.replace(/\s/g, '').length < 20) return { problem: `${file} is empty or too short to be a licence` };
	return { folder, text, spdx: identify(text), sha256: crypto.createHash('sha256').update(text).digest('hex') };
}

/**
 * The notices of others that lie beside the licence file of a shader (`THIRD-PARTY` or `NOTICE`, any case,
 * with or without `.md` or `.txt`): by the name they have there. Or why one cannot be taken.
 */
export function findNotices(sandbox: Sandbox, { folder }: Licence): Map<string, Buffer> | { problem: string } {
	const notices = new Map<string, Buffer>();
	try {
		for (const name of sandbox.list(folder).filter(name => NOTICE.test(name))) {
			const file = folder ? `${folder}/${name}` : name;
			if (sandbox.kind(file) === 'file') notices.set(name, sandbox.bytes(file));
		}
	} catch (thrown) {
		return { problem: messageOf(thrown) };
	}
	return notices;
}
