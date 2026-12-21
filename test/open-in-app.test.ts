// The button that opens a shader's page in the app: whom it is offered to, and the address it opens. No Chrome needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Entry } from '../format/site.ts';
import { shaderFolder } from '../format/addresses.ts';
import { APP, appAddress, canOpenApp, NO_APP } from '../pages/src/open-in-app.ts';
import { SITE, tmp, withPages } from './helpers.ts';

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0';
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const TABLET = 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

test('an Android phone with a browser is offered the app', () => {
	for (const agent of [CHROME_ANDROID, FIREFOX_ANDROID, SAMSUNG, TABLET]) assert.equal(canOpenApp(agent), true, agent);
});

test('nobody else is: a desk, an iPhone, an iPad, a view inside another app', () => {
	const others = [
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
		'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
		'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1',
		'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
		// A web view of another app opens no intent: address.
		'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
		'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0]',
		'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36 Instagram 330.0.0.0 Android',
		'',
	];
	for (const agent of others) assert.equal(canOpenApp(agent), false, agent);
});

test('the address is the page itself as an intent for the debug app, falling back to the page', () => {
	const page = new URL('https://antonpieper.github.io/shadereditor-community/shaders/AntonPieper/Aurora/');
	const address = appAddress(page);
	assert.equal(
		address,
		`intent://antonpieper.github.io/shadereditor-community/shaders/AntonPieper/Aurora/#Intent;scheme=https;package=${APP};S.browser_fallback_url=https%3A%2F%2Fantonpieper.github.io%2Fshadereditor-community%2Fshaders%2FAntonPieper%2FAurora%2F%23no-app;end`,
	);
	assert.ok(!address.slice(0, address.indexOf('#Intent;')).includes('#'), 'the address the app gets has no fragment: it reads the page');
	// No Play Store address, no other app: the one named, or the page.
	assert.equal(APP, 'de.markusfisch.android.shadereditor.debug');
	assert.ok(!address.includes('market:') && !address.includes('play.google'));
});

test('a name with characters an intent address reads as its own stays inside its place', () => {
	// shaderPage's own encoding of `a;b=c d#e%f`: the id is a folder of the page, each part encoded.
	const page = new URL('https://list.test/community/shaders/anna/a%3Bb%3Dc%20d~23e~25f/');
	const address = appAddress(page);
	const [place, rest = ''] = address.split('#Intent;');
	assert.equal(place, 'intent://list.test/community/shaders/anna/a%3Bb%3Dc%20d~23e~25f/');
	assert.equal(rest.split(";").length, 4, rest);
	const fallback = rest.split(';').find(part => part.startsWith('S.browser_fallback_url='));
	assert.equal(decodeURIComponent(fallback?.slice('S.browser_fallback_url='.length) ?? ''), `${page.href}#${NO_APP}`, 'comes back exactly');
});

/** The data of a site with these shaders and nothing else, written by hand: no repository, no browser. */
function dataOf(ids: string[]): string {
	const dir = tmp('community-data-');
	const write = (rel: string, json: unknown): void => {
		fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
		fs.writeFileSync(path.join(dir, rel), JSON.stringify(json));
	};
	const entries = ids.map((id): Entry => ({
		id, name: id.slice(id.indexOf('/') + 1), line: '', author: id.slice(0, id.indexOf('/')), repository: 'https://git.test/a', commit: 'c', code: null,
		entry: `${id.slice(id.indexOf('/') + 1)}.frag`, licence: 'MIT', licenceText: 'licences/a.txt', groups: [], subject: null, folder: id.slice(id.indexOf('/') + 1), passes: 1, picture: 'p.webp', square: 's.webp',
		run: null, zip: { url: 'z.zip', bytes: 10, sha256: '0'.repeat(64) }, likes: 0, dislikes: 0, comments: 0, opens: 0, talk: null, since: '2026-12-20', changed: '2026-12-20',
	}));
	const authors = [...new Set(entries.map(entry => entry.author))];
	write('index.json', { version: 1, moved: null, add: null, report: null, shaders: entries.length, authors: authors.length, page: 50, groups: { touch: 0, tilt: 0, multipass: 0, wallpaper: 0 }, subjects: {}, picks: [] });
	write('search.json', { version: 1, fields: ['id', 'name', 'line', 'author', 'square', 'subject', 'folder', 'groups'], shaders: entries.map(entry => [entry.id, entry.name, '', entry.author, entry.square, null, entry.folder, []]) });
	write('moved-ids.json', { version: 1, moved: {} });
	write('lists/new-1.json', { list: 'new', page: 1, pages: 1, total: entries.length, shaders: entries });
	for (const author of authors) {
		const own = entries.filter(entry => entry.author === author);
		write(`lists/by-${author}-1.json`, { list: `by-${author}`, page: 1, pages: 1, total: own.length, shaders: own });
	}
	return dir;
}

test('the built page of a shader holds the link, hidden until a script finds an Android phone', () => {
	const ids = ['anna/Aurora', 'anna/GLES 3', 'anna/a;b=c d#e%f'];
	const site = withPages(dataOf(ids));
	for (const id of ids) {
		const html = fs.readFileSync(path.join(site, 'shaders', shaderFolder(id), 'index.html'), 'utf8');
		const links = [...html.matchAll(/<a class="open-app" href="([^"]*)"([^>]*)>Open in app<\/a>/g)];
		assert.equal(links.length, 1, id);
		const [, href = '', rest = ''] = links[0] ?? [];
		assert.match(rest, /\bhidden\b/, 'nothing of it shows without the script');
		const own = href.slice('intent://'.length, href.indexOf('#Intent;'));
		assert.equal(`https://${own}`, new URL(SITE).origin + new URL(SITE).pathname + `shaders/${shaderFolder(id).split('/').map(encodeURIComponent).join('/')}/`, id);
		assert.equal(href.split(';').filter(part => part.startsWith('package=')).join(), `package=${APP}`);
		assert.equal(href.split(';').length, 5, `the address, scheme, package, fallback and end, nothing more: ${href}`);
	}
});
