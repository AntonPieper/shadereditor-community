// The tags of a search: which of a shader's a typed word means, as the app's search decides it (Finding, Tags.plain,
// TagWords.language). The tags themselves and their names come with search.json, read by the app's own code.

/** Where the names of a language stand in a row of `words` in search.json. */
export function languageOf(locale: string): number {
	const [language = '', ...rest] = locale.split('-');
	const has = (...parts: string[]): boolean => rest.some(part => parts.includes(part));
	switch (language.toLowerCase()) {
		case 'de': return 1;
		case 'ru': return 2;
		case 'uk': return 3;
		case 'zh': return has('Hant') || !has('Hans') && has('TW', 'HK', 'MO') ? 5 : 4;
		default: return 0;
	}
}

/** A word without case, hyphens, blanks and, for a Latin letter, its accent. */
export function plainTag(word: string): string {
	let kept = '';
	let isLatin = false;
	for (const c of word.normalize('NFKD')) {
		if (/[\p{L}\p{Nd}]/u.test(c)) {
			isLatin = c.codePointAt(0)! < 0x250;
			kept += c;
		} else if (!isLatin && /[\p{Mn}\p{Mc}]/u.test(c)) kept += c;
	}
	return kept.toLowerCase();
}

/**
 * The names, in `language`, of the `tags` that `typed` means: it begins one, in any language. It has two characters
 * or more, or starts with #, or is a sign of a language that needs no more, as 水; a # alone means any tag.
 */
export function tagsMeant(typed: string, tags: readonly string[], words: Record<string, string[]>, language: number): string[] {
	const plain = plainTag(typed);
	const isEnough = plain ? typed.startsWith('#') || plain.length > 1 || plain.codePointAt(0)! >= 0x2e80 : typed === '#';
	if (!isEnough) return [];
	return tags.flatMap(tag => {
		const names = Object.hasOwn(words, tag) ? words[tag]! : null;
		return (names ?? [tag]).some(name => plainTag(name).startsWith(plain)) ? [names?.[language] ?? tag] : [];
	});
}
