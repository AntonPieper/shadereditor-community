// The addresses of the site, in the pages and in their scripts.
import { shaderPage } from '../../format/addresses.ts';

/** The top of the site, with a slash at its end. */
export const TOP = import.meta.env.BASE_URL;

/** A shader's page. */
export const shaderAddress = (id: string): string => TOP + shaderPage(id);

/** A page of a list; `key` is that of the files in lists/. */
export function listAddress(key: string, page = 1): string {
	const folder = key.startsWith('by-') ? `by/${key.slice('by-'.length)}` : key;
	return `${TOP}${folder}/${page > 1 ? `${page}/` : ''}`;
}

export const SEARCH = `${TOP}search/`;

export const searchAddress = (words: string): string => `${SEARCH}?q=${encodeURIComponent(words)}`;

/** The address of a file of this site; null for anything that leads elsewhere. */
export function inside(rel: string): string | null {
	const top = new URL(TOP, 'http://site.invalid');
	const address = URL.parse(rel, top);
	return address?.href.startsWith(top.href) ? address.pathname : null;
}

/** An address that leads out of the site, if it is https. */
export const outside = (address: string | null): string | null => address !== null && URL.parse(address)?.protocol === 'https:' ? address : null;
