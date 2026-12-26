// The explanation that travels with a shader: the README*.md in its own folder and the pictures these show from inside
// that folder. It is an extra: what cannot go along is left out and said, and never refuses the shader.
import { HEAD } from './readme.ts';
import type { Sandbox } from './sandbox.ts';
import { messageOf, oneLine } from './text.ts';
import { namesProblem } from './zip.ts';

const README = /^readme.*\.md$/i;
/** `![alt](target "title")`, the target as the app's MarkdownRender reads it. */
const PICTURE = /!\[[^\[\]]*\]\(\s*(<[^<>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\s*\)/g;

export interface Room {
	files: number;
	bytes: number;
}

/**
 * Add to `files` the explanation of the shader that runs `rel`, as far as it fits into `room` (what a ZIP may hold in
 * all). Only a shader that is a folder has a folder of its own. Gives a sentence for each thing left out.
 */
export function addExplanation(folder: Sandbox, rel: string, files: Map<string, Buffer>, room: Room): string[] {
	if (!rel.endsWith('/main.frag')) return [];
	const dir = rel.slice(0, -'/main.frag'.length);
	const left: string[] = [];
	const leave = (what: string, why: string): void => { left.push(oneLine(`${what} is left out: ${why}`)); };
	let bytes = [...files.values()].reduce((sum, file) => sum + file.length, 0);

	/** Take the file at `path`; what is in it, or null when it is left out. */
	const take = (path: string): Buffer | null => {
		try {
			const found = spelled(folder, path);
			if (found === null || folder.kind(found) !== 'file') {
				leave(path, 'there is no such file');
				return null;
			}
			const known = files.get(found);
			if (known) return known;
			if (files.size >= room.files) leave(path, `the ZIP would hold more than ${room.files} files`);
			else if (bytes + folder.size(found) > room.bytes) leave(path, `the files of the shader together would be larger than ${room.bytes >> 20} MiB`);
			else {
				const problem = namesProblem([...files.keys(), found]);
				if (problem) leave(path, problem);
				else {
					const content = folder.bytes(found);
					files.set(found, content);
					bytes += content.length;
					return content;
				}
			}
		} catch (thrown) {
			leave(path, messageOf(thrown));
		}
		return null;
	};

	// The pages first: a picture without the page that shows it is of no use.
	const pages: [string, Buffer][] = [];
	try {
		const own = spelled(folder, dir);
		for (const name of own === null ? [] : folder.list(own).filter(name => README.test(name))) {
			const content = take(`${own}/${name}`);
			if (content) pages.push([`${own}/${name}`, content]);
		}
	} catch (thrown) {
		leave(`the README of ${dir}`, messageOf(thrown));
	}
	const asked = new Set<string>();
	for (const [page, content] of pages) {
		for (const target of picturesOf(content.subarray(0, HEAD).toString('utf8'))) {
			const path = inside(page.slice(0, page.lastIndexOf('/')), target);
			if (path === null) leave(`the picture ${target} of ${page}`, "it does not lie in the shader's folder");
			else if (!asked.has(path)) {
				asked.add(path);
				take(path);
			}
		}
	}
	return left;
}

/** The first picture the README.md of a shader's folder shows, by its path, or what its target is when it cannot be one. */
export function firstPicture(folder: Sandbox, rel: string): { path: string } | { target: string; why: string } | null {
	if (!rel.endsWith('/main.frag')) return null;
	const dir = rel.slice(0, -'/main.frag'.length);
	try {
		const own = spelled(folder, dir);
		const names = own === null ? [] : folder.list(own).filter(name => /^readme\.md$/i.test(name));
		const page = names.includes('README.md') ? 'README.md' : names[0];
		if (own === null || page === undefined) return null;
		const target = picturesOf(new TextDecoder('utf-8').decode(folder.bytes(`${own}/${page}`, HEAD)))[0];
		if (target === undefined) return null;
		const path = inside(own, target);
		if (path === null) return { target, why: "it does not lie in the shader's folder" };
		const found = spelled(folder, path);
		return found === null ? { target, why: 'there is no such file' } : { path: found };
	} catch {
		// What cannot be read is said where the explanation is taken.
		return null;
	}
}

/** The targets of the pictures a page shows, in order; what stands in code is not shown. */
function picturesOf(text: string): string[] {
	const shown = text.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, '').replace(/(`+)(?:(?!\n\n)[\s\S])*?\1/g, '');
	return [...shown.matchAll(PICTURE)].map(match => match[1] ?? '').filter(target => target !== '');
}

/** The path a target names, from the top of the author's folder; null when it is not inside `dir`. */
function inside(dir: string, target: string): string | null {
	const written = target.replace(/^<|>$/g, '').trim().split(/[?#]/)[0] ?? '';
	if (/^[a-z][a-z0-9+.-]*:/i.test(written) || written.startsWith('/')) return null;
	let path = written;
	try {
		path = decodeURIComponent(written);
	} catch {
		// A "%" that starts no escape: as written, as in the app.
	}
	const names = dir.split('/');
	for (const name of path.normalize('NFC').split('/')) {
		if (name === '..') {
			if (!names.length) return null;
			names.pop();
		} else if (name && name !== '.') names.push(name);
	}
	const found = names.join('/');
	return found.startsWith(`${dir.normalize('NFC')}/`) ? found : null;
}

/** `path` as the folders spell it, by case too, which not every disk minds; null when there is no such thing. */
function spelled(folder: Sandbox, path: string): string | null {
	const found: string[] = [];
	for (const name of path.split('/')) {
		const at = found.join('/');
		if (folder.kind(at) !== 'folder') return null;
		const names = folder.list(at);
		const same = names.includes(name) ? name : names.find(listed => listed.normalize('NFC') === name.normalize('NFC'));
		if (same === undefined) return null;
		found.push(same);
	}
	return found.join('/');
}
