// Opening a shader's page in the ShaderEditor app. Nothing here touches the page, so that a test can hold it.

/**
 * The app that can take it: the debug build, the only one that may use the network so far. The app of the store has
 * no such permission; it takes this over when it has (and the filter of its manifest with it).
 */
export const APP = 'de.markusfisch.android.shadereditor.debug';

/** What the page's address ends in when the app was not there to take the link and the browser came back to the page. */
export const NO_APP = 'no-app';

/** Where the app can be had. */
export const RELEASES = 'https://github.com/AntonPieper/ShaderEditor/releases/latest';

/**
 * An Android phone's browser. Not one on a desk or an iPhone, where the address could only fail, and not a web view
 * inside another app (`; wv)`, a Facebook or Instagram browser), which opens no `intent:` address.
 */
export function canOpenApp(userAgent: string): boolean {
	return /\bAndroid\b/.test(userAgent) && !/;\s*wv\)/.test(userAgent) && !/\bFB_IAB\b|\bInstagram\b/.test(userAgent);
}

/**
 * The address that opens `page` in the app, as Chrome's documentation describes it
 * (https://developer.chrome.com/docs/android/intents): the page's own address as an intent, explicit about the package,
 * which the app of the store would not take, and with the page itself to go back to where the app is not: with a fragment,
 * so that the page can say so. The app's own address has none, so what it reads is the page's.
 */
export function appAddress(page: URL): string {
	const { protocol, host, pathname } = page;
	// The values of an address that Android reads are cut at `;` and `=`; the page's own, which it is encoded, has neither.
	return `intent://${host}${pathname}#Intent;scheme=${protocol.slice(0, -1)};package=${APP};S.browser_fallback_url=${encodeURIComponent(`${page.href}#${NO_APP}`)};end`;
}
