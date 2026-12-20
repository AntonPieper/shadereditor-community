// The site was one page once, and the part of its address after # said what it showed. Such links lead on:
//   #list:touch:2, #list:by-anna   a page of a list
//   #search:ink                    what a search finds
//   #anna/Rain                     a shader, by its id (no author's name has a colon)
import { listAddress, searchAddress, shaderAddress } from '../addresses.ts';

function decoded(text: string): string {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
}

function leadOn(): void {
	const asked = decoded(location.hash.slice(1));
	if (!asked) return;
	const [, key, page] = /^list:([A-Za-z0-9-]+)(?::([1-9]\d{0,5}))?$/.exec(asked) ?? [];
	const words = /^search:(.*)$/s.exec(asked)?.[1];
	if (key !== undefined) location.replace(listAddress(key, Number(page ?? 1)));
	else if (words !== undefined) location.replace(searchAddress(words));
	else location.replace(shaderAddress(asked));
}

leadOn();
addEventListener('hashchange', leadOn);
