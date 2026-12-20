// picks.md: headings ("## Calm") and the shaders under them as links, written by hand. A link's
// address may be the id of a shader ("anton/Ink"), or the address of its file or folder at its
// author's host, below the address the author's line in authors.md gives.
import { splitAddress, type Author } from './authors.ts';

interface PickList {
	heading: string;
	links: { text: string; target: string }[];
}

/** The headings of a picks.md with their links; text before the first heading is for people. */
export function parsePicks(text: string): PickList[] {
	const lists: PickList[] = [];
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const heading = /^## \s*(.*?)\s*#*\s*$/.exec(line)?.[1];
		if (heading !== undefined) {
			lists.push({ heading, links: [] });
			continue;
		}
		const [, name, target] = /^\s*[-*+]\s+\[([^\]]*)\]\(\s*([^)\s]*)\s*\)/.exec(line) ?? [];
		if (name !== undefined && target !== undefined) lists.at(-1)?.links.push({ text: name, target });
	}
	return lists;
}

/** "Ink/main.frag", "Ink/" and "Ink.frag" without what an id leaves out. */
const bare = (file: string): string => file.replace(/\/+$/, '').replace(/\/main\.frag$/i, '').replace(/\.frag$/i, '');

/** "Wallpapers/Ink/main.frag" is the shader "Ink", as the id leaves a folder of its author out (one level, as the README reader reads); deeper stays as it is. */
const shaderOf = (file: string): string => {
	const path = bare(file).split('/');
	return path.length === 2 ? path[1] ?? '' : path.join('/');
};

/** The address of a file as that of a folder: hosts show the two under different names. */
const asFolder = (address: string): string => address.replace(/\/-\/blob\//, '/-/tree/').replace(/\/blob\//, '/tree/').replace(/\/+$/, '');

/** The branch a host puts between a repository and a file in it. */
const BRANCH = /^(?:-\/)?(?:tree|src\/branch)\/[^/]+\//;

/** The id a pick's link names, or null. */
export function pickId(target: string, authors: Author[]): string | null {
	let decoded: string;
	try {
		decoded = decodeURIComponent(target);
	} catch {
		return null;
	}
	if (!/^[a-z][a-z0-9+.-]*:/i.test(decoded)) {
		const [name, ...rest] = decoded.split('/');
		const isKnown = authors.some(author => author.name === name);
		return isKnown && rest.length ? `${name}/${shaderOf(rest.join('/'))}` : null;
	}
	const address = asFolder(decoded);
	for (const author of authors) {
		const base = `${asFolder(decodeURIComponent(author.address))}/`;
		if (!address.startsWith(base)) continue;
		const split = splitAddress(author.address);
		const isWholeRepository = !('error' in split) && split.marker === null;
		const file = address.slice(base.length);
		return `${author.name}/${shaderOf(isWholeRepository ? file.replace(BRANCH, '') : file)}`;
	}
	return null;
}

/** The shaders picked under one heading, by their ids. */
export interface Picked {
	heading: string;
	ids: string[];
}

/** The picks that exist; `notes` gets a sentence for each link that leads nowhere. */
export function resolvePicks(text: string, authors: Author[], exists: (id: string) => boolean, notes: string[]): Picked[] {
	return parsePicks(text).map(({ heading, links }) => {
		const ids: string[] = [];
		for (const link of links) {
			const id = pickId(link.target, authors);
			if (id && exists(id)) ids.push(id);
			else notes.push(`picks.md: "${link.text}" under "${heading}" leads to no listed shader`);
		}
		return { heading, ids };
	});
}
