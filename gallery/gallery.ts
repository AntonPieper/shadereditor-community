// The gallery: reads the site's JSON (FORMAT.md, version 1) and shows it. What strangers wrote (names,
// sentences, authors) only ever becomes text. The address of the page says what it shows:
//   #                    the picks
//   #list:touch:2        page 2 of a list; a key of lists/
//   #search:ink          what a search finds
//   #anna/Rain           one shader, by its id (no author's name has a colon)
import type { RunFile } from '../format/run.ts';
import type { Entry, Group, Index, ListPage, MovedIds, SearchField, SearchFile } from '../format/site.ts';
import type { Ending } from './player.ts';

type ListKey = 'new' | Group;
const LISTS: [key: ListKey, name: string, line: string][] = [   // in the order shown; each only when it holds something
	['new', 'New', 'What was added last comes first.'],
	['wallpaper', 'Wallpapers', 'Their authors made them for the home screen.'],
	['touch', 'Touch', 'They answer your finger.'],
	['tilt', 'Tilt', 'They follow how you hold the phone.'],
	['sound', 'Sound', 'They listen through the microphone.'],
	['camera', 'Camera', 'They look through the camera.'],
	['clock', 'Clock', 'They know the date and the time.'],
	['phone', 'Phone', 'They read the phone itself: its battery, its light sensor, its notifications.'],
	['multipass', 'Multipass', 'Each frame is drawn in several passes that build on one another.'],
];
/** What a browser has not. */
type PhoneGroup = 'tilt' | 'sound' | 'camera' | 'phone';
const PHONE_GROUPS: PhoneGroup[] = ['tilt', 'sound', 'camera', 'phone'];
const ON_THE_PHONE: Record<PhoneGroup, string> = {
	tilt: 'follows how you tilt and turn it',
	sound: 'listens through the microphone',
	camera: 'looks through the camera',
	phone: 'reads the phone itself, such as its battery or its light sensor',
};
const HERE: Record<PhoneGroup, string> = { tilt: 'as if held still', sound: 'in silence', camera: 'with a drawn face in place of the camera', phone: 'with fixed values' };
const ENDED: Record<Ending | 'file', string> = {
	none: 'This browser cannot run it: it has no WebGL 2. The picture shows how it looks.',
	compile: 'It does not run on this device: its graphics driver refuses the code. The picture shows how it looks.',
	lost: 'It stopped because the graphics driver gave up on it. The picture shows how it looks.',
	heavy: 'It is too heavy for this device and was stopped. The picture shows how it looks.',
	file: 'It could not be loaded. Check your connection, then run it again.',
};

/** An element that index.html has. */
function $<Found extends Element = HTMLElement>(selector: string): Found {
	const found = document.querySelector<Found>(selector);
	if (!found) throw new Error(`${selector} is not in the page`);
	return found;
}
const main = $('main'), nav = $('nav'), form = $<HTMLFormElement>('form'), input = $<HTMLInputElement>('input');
const still = matchMedia('(prefers-reduced-motion: reduce)');

type Child = Node | string | null;
type Props<Tag extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[Tag]> & { [attribute: `aria-${string}`]: string };
/** An element with properties and children; a string is text, never HTML. */
function el<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, props: Props<Tag> | null, ...children: Child[]): HTMLElementTagNameMap[Tag] {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(props ?? {})) if (k in e) Reflect.set(e, k, v); else e.setAttribute(k, String(v));
	e.append(...children.filter(c => c !== null).filter(c => c !== ''));
	return e;
}
/** A link out of the site if `url` is https, else its text alone. */
function outside(url: string, text: string): Node {
	let ok = false;
	try { ok = new URL(url).protocol === 'https:'; } catch { }
	return ok ? el('a', { href: url, rel: 'noopener' }, text) : document.createTextNode(text);
}
/** The address of a file of this site; null for anything that leads elsewhere. */
function inside(rel: string): string | null {
	try { const u = new URL(rel, location.href); return typeof rel === 'string' && u.origin === location.origin && u.protocol === location.protocol ? u.href : null; } catch { return null; }
}

// ---------------------------------------------------------------- data
const files = new Map<string, Promise<unknown>>();
/** The JSON of a file, read once; null when there is no such file. Anything else that fails throws, and is asked again next time. */
function json<T>(rel: string): Promise<T | null> {
	let file = files.get(rel);
	if (!file) {
		file = fetch(rel).then(r => { if (r.ok) return r.json(); if (r.status === 404) return null; throw new Error(`${rel}: ${r.status}`); });
		files.set(rel, file);
		file.catch(() => files.delete(rel));
	}
	return file as Promise<T | null>;   // what the file holds is FORMAT.md's promise
}
const known = new Map<string, Entry>();   // id -> entry, from every page read
const keep = (entries: Entry[]): Entry[] => { for (const e of entries) known.set(e.id, e); return entries; };

/** The entry of `id`: from what was read, else from its author's list. null when it is gone. */
async function entryOf(id: string): Promise<Entry | null> {
	const [author = ''] = id.split('/');
	if (!/^[A-Za-z0-9-]+$/.test(author)) return null;
	for (let n = 1, pages = 1; !known.has(id) && n <= pages; n++) {
		const list = await json<ListPage>(`lists/by-${author}-${n}.json`);
		if (!list) break;
		pages = list.pages; keep(list.shaders);
	}
	return known.get(id) || null;
}

const idHash = (id: string): string => '#' + id.split('/').map(encodeURIComponent).join('/');
const listHash = (key: string, page = 1): string => key === 'picks' ? '#' : `#list:${key}${page > 1 ? ':' + page : ''}`;

type Route =
	| { view: 'picks' }
	| { view: 'list'; key: string; author: string | null; page: number }
	| { view: 'search'; words: string }
	| { view: 'shader'; id: string };
type RouteOf<View extends Route['view']> = Extract<Route, { view: View }>;

/** What the address asks for. */
function route(): Route {
	let h: string;
	try { h = decodeURIComponent(location.hash.slice(1)); } catch { h = location.hash.slice(1); }
	if (!h) return { view: 'picks' };
	const [, by = '', name, page = '1'] = /^list:(by-)?([A-Za-z0-9-]+)(?::([1-9]\d{0,5}))?$/.exec(h) ?? [];
	if (name && (by || LISTS.some(l => l[0] === name))) return { view: 'list', key: by + name, author: by ? name : null, page: Number(page) };
	const words = /^search:(.*)$/s.exec(h)?.[1];
	if (words !== undefined) return { view: 'search', words };
	return { view: 'shader', id: h };
}

/** What the page shows for an address. */
interface View {
	/** Empty for the first page, which has the name of the site alone. */
	title: string;
	nodes: (Node | null)[];
	/** Called once it is shown. */
	shown?: () => void;
	/** What the picture that was tapped becomes. */
	hero?: HTMLElement;
}

// ---------------------------------------------------------------- pieces
const picture = (src: string, width: number, height: number, lazy: boolean) => el('img', { ...(lazy ? { loading: 'lazy' as const } : {}), decoding: 'async', alt: '', width, height, src: inside(src) || '' });

function entry(e: Entry, lazy: boolean): HTMLElement {
	const by = [e.author, e.likes > 0 && `${e.likes} ${e.likes === 1 ? 'like' : 'likes'}`, e.comments > 0 && `${e.comments} ${e.comments === 1 ? 'comment' : 'comments'}`];
	return el('li', { className: 'entry' },
		el('a', { href: idHash(e.id) }, picture(e.picture, 270, 600, lazy), el('span', null, e.name)),
		e.line ? el('p', null, e.line) : null,
		el('p', { className: 'by' }, by.filter(part => part !== false).join(', ')));
}
const grid = (entries: Entry[], lazy: boolean) => el('ul', { className: 'grid' }, ...entries.map(e => entry(e, lazy)));

function pager(page: number, pages: number, hash: (page: number) => string): HTMLElement | null {
	if (pages < 2) return null;
	return el('nav', { className: 'pages', 'aria-label': 'Pages' },
		page > 1 ? el('a', { href: hash(page - 1), rel: 'prev' }, 'Previous') : null,
		el('span', null, `Page ${page} of ${pages}`),
		page < pages ? el('a', { href: hash(page + 1), rel: 'next' }, 'Next') : null);
}
const heading = (text: string) => el('h1', { tabIndex: -1 }, text);
const message = (title: string, text: string, ...more: Child[]): View => ({ title, nodes: [heading(title), el('div', { className: 'message' }, el('p', null, text), ...more)] });

// ---------------------------------------------------------------- views: each gives { title, nodes }
function picks(index: Index): View {
	return { title: '', nodes: [
		heading('Pictures that move, drawn by code'),
		el('p', null, 'Each is a shader, a small program. Tap one to run it; the Android app ShaderEditor puts it on your home screen.'),
		el('div', { className: 'picks' }, ...index.picks.map((p, i) => el('section', null, el('h2', null, p.heading), grid(keep(p.shaders), i > 0)))),
	] };
}

async function list(r: RouteOf<'list'>): Promise<View> {
	const data = await json<ListPage>(`lists/${r.key}-${r.page}.json`);
	if (!data) return message('Nothing here', r.page > 1 ? 'This list has fewer pages now.' : 'This list holds nothing now.', el('p', null, el('a', { href: r.page > 1 ? listHash(r.key) : '#' }, r.page > 1 ? 'Its first page' : 'Back to the picks')));
	const [, name, line] = LISTS.find(l => l[0] === r.key) ?? [null, `Shaders by ${r.author}`, ''];
	return { title: name, nodes: [heading(name), line ? el('p', null, line) : null, el('section', null, grid(keep(data.shaders), true)), pager(r.page, data.pages, n => listHash(r.key, n))] };
}

const FOUND = 50;
const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
type Row = Record<SearchField, string>;
let shelf: [name: string, everything: string, row: Row][] | null = null;   // search.json, made ready
let shown = 1;      // how many times FOUND results are shown
async function search(r: RouteOf<'search'>): Promise<View> {
	if (!shelf) {
		const data = await json<SearchFile>('search.json');
		if (!data) throw new Error('no search.json');
		shelf = data.shaders.map(cells => { const cell = (field: SearchField) => cells[data.fields.indexOf(field)] ?? ''; const row = { id: cell('id'), name: cell('name'), line: cell('line'), author: cell('author'), square: cell('square') }; return [plain(row.name), plain(`${row.name} ${row.line} ${row.author}`), row]; });
	}
	const words = plain(r.words).split(/\s+/).filter(Boolean), q = r.words.trim();
	const [first] = words;
	if (first === undefined) return { title: 'Search', nodes: [heading('Search'), el('p', null, 'Type a name, an author, or what a shader shows.')] };
	const hits = shelf.filter(s => words.every(w => s[1].includes(w)));
	const rank = (s: [string, ...unknown[]]) => s[0].startsWith(first) ? 0 : words.every(w => s[0].includes(w)) ? 1 : 2;
	hits.sort((a, b) => rank(a) - rank(b));
	const title = `Search: ${q}`;
	if (!hits.length) return { title, nodes: [heading(`Nothing found for “${q}”`), el('p', { role: 'status' }, 'Try one word, or part of one. The lists above sort shaders by what they answer to.')] };
	const rows = hits.slice(0, FOUND * shown).map(([, , e]) => el('li', { className: 'entry' },
		el('a', { href: idHash(e.id) }, picture(e.square, 144, 144, true), el('span', null, e.name)),
		e.line ? el('p', null, e.line) : null, el('p', { className: 'by' }, e.author)));
	const more = hits.length > rows.length ? el('button', { type: 'button', onclick: () => { shown++; show(false); } }, 'Show more') : null;
	return { title, nodes: [heading(`“${q}”`), el('p', { role: 'status' }, `${hits.length} ${hits.length === 1 ? 'shader' : 'shaders'}`), el('ul', { className: 'found' }, ...rows), more && el('div', { className: 'message' }, more)] };
}

const bytes = (n: number): string => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
const join = (parts: string[]): string => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

async function shader(r: RouteOf<'shader'>, tapped: boolean): Promise<View | null> {
	const e = await entryOf(r.id);
	if (!e) {
		const moved = await json<MovedIds>('moved-ids.json'), to = moved && Object.hasOwn(moved.moved, r.id) ? moved.moved[r.id] : null;
		if (to && to !== r.id) { location.replace(idHash(to)); return null; }   // the change of address shows it
		return message('This shader is gone', 'Its author removed it or gave it another name.', el('p', null, el('a', { href: '#' }, 'See the picks')));
	}
	const groups = PHONE_GROUPS.filter(g => e.groups.includes(g)), touch = e.groups.includes('touch');
	const status = el('p', { role: 'status' });
	const run = el('button', { type: 'button', className: 'run', 'aria-label': `Run ${e.name}` }, 'Run');
	const stop = el('button', { type: 'button', hidden: true }, 'Stop');
	const stage = el('div', { className: 'stage' }, picture(e.picture, 270, 600, false), run);
	stage.dataset.state = 'still';
	if (touch) stage.dataset.touch = '';
	const ended = (why: Ending | 'file') => { stop.hidden = true; status.textContent = ENDED[why]; };
	const start = async () => {
		status.textContent = '';
		stage.dataset.state = 'starting';
		const file = e.run && inside(e.run);
		if (!file) { ended('file'); return; }
		let loaded: [RunFile | null, Player] | null;
		try { loaded = await Promise.all([json<RunFile>(file), loadPlayer()]); } catch { loaded = null; }
		if (!stage.isConnected || stage.dataset.state !== 'starting') return;   // left or stopped meanwhile
		const [job, player] = loaded ?? [];
		if (!player || !job || job.version !== 1) { stage.dataset.state = 'still'; ended('file'); return; }
		stop.hidden = false;
		if (document.activeElement === run) stop.focus();
		player.start(stage, job, { touch, ended });
	};
	run.onclick = start;
	stop.onclick = () => { halt(); stop.hidden = true; run.focus(); };
	if (!e.run) { run.hidden = true; status.textContent = 'It cannot run on this page yet. The picture shows how it looks.'; }

	const from = last && last.view !== 'shader' ? last : { view: 'picks', hash: '#', name: 'Picks' };
	const back = el('a', { className: 'back', href: from.hash }, `Back to ${from.name}`);
	back.onclick = ev => { if (last && last.direct && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey) { ev.preventDefault(); history.back(); } };
	const talk = e.talk ? outside(e.talk, e.comments > 0 ? `${e.comments} ${e.comments === 1 ? 'comment' : 'comments'}` : 'Like or comment') : null;
	const zip = inside(e.zip.url), licence = inside(e.licenceText);
	const view = {
		title: e.name,
		nodes: [el('article', { className: 'shader' }, back, stage, el('div', { className: 'about' },
			status,
			heading(e.name),
			e.line ? el('p', null, e.line) : null,
			el('p', { className: 'quiet' }, 'By ', outside(e.repository, e.author), ', ', licence ? el('a', { href: licence }, e.licence === 'other' ? 'its own licence' : `${e.licence} licence`) : e.licence,
				e.likes > 0 ? `, ${e.likes} ${e.likes === 1 ? 'like' : 'likes'}` : '', ...(talk ? [', ', talk] : [])),
			el('div', { className: 'actions' }, zip ? el('a', { href: zip, download: '' }, 'Download', el('small', null, bytes(e.zip.bytes))) : null, stop),
			el('p', { className: 'quiet' }, 'In ShaderEditor, open Settings, tap Import library and pick the downloaded ZIP.'),
			groups.length ? el('p', { className: 'more' }, `On the phone it ${join(groups.map(g => ON_THE_PHONE[g]))}. Here it is drawn ${join(groups.map(g => HERE[g]))}.`) : null,
			el('p', { className: 'more' }, el('a', { href: `#list:by-${e.author}` }, `More by ${e.author}`))))],
		// Strangers' code runs after a tap: the one that opened it from a list, or the one on Run.
		shown: () => { if (tapped && e.run && !still.matches) start(); },
		hero: stage,
	};
	return view;
}

type Player = typeof import('./player.ts');
let player: Player | null = null;   // not there until a first shader was run
const halt = () => player?.stop();
/** The player and all it imports. */
const PLAYER = ['player.js', 'fingers.js', 'quality.js', ...['camera', 'engine', 'pace', 'painter', 'pass', 'phone', 'program', 'samplers', 'shader', 'targets', 'textures', 'uniforms', 'values'].map(name => `engine/${name}.js`)];
/**
 * The player, loaded when the first shader is run. A browser never asks again for a module that once failed to
 * load, so the files are fetched first: only when all of them are there are they imported, from its cache.
 */
async function loadPlayer(): Promise<Player> {
	if (!player) {
		await Promise.all(PLAYER.map(async rel => {
			const r = await fetch(rel);
			if (!r.ok) throw new Error(`${rel}: ${r.status}`);
			await r.arrayBuffer();
		}));
		player = await import('./player.ts');
	}
	return player;
}

// ---------------------------------------------------------------- from one view to the next
interface Place {
	view: Route['view'];
	hash: string;
	/** What a link back calls it. */
	name: string;
}
const scrolled = new Map<string, number>();   // address -> how far down it was left
let tap: HTMLAnchorElement | null = null;               // the entry whose link was followed, until its view is shown
let followed = false;         // the address changed by a link of this page, not by back or forward
let now: Place | null = null;   // what is shown
let last: Place & { direct: boolean } | null = null;   // the list before it; `direct`: one step back in the history
let turn = 0;
history.scrollRestoration = 'manual';

function names() {
	const r = route();
	for (const a of nav.querySelectorAll('a')) {
		if (a.hash === location.hash || (r.view === 'list' && a.getAttribute('href') === listHash(r.key))) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
		else a.removeAttribute('aria-current');
	}
}

/** Show what the address says. `moved`: it is another address than before. */
async function show(moved: boolean): Promise<void> {
	const mine = ++turn, r = route(), hash = location.hash || '#', tapped = tap, byLink = followed;
	tap = null; followed = false;
	let view: View | null;
	if (moved) halt();
	if (moved && now) scrolled.set(now.hash, scrollY);
	if (moved && now && now.view !== 'shader') last = { ...now, direct: byLink };
	else if (moved && last) last.direct = false;
	main.setAttribute('aria-busy', 'true');
	try {
		const index = await json<Index>('index.json');
		if (!index) throw new Error('no index.json');
		if (index.version !== 1) view = message('This page is too old', `The list is written in a newer form (${String(index.version)}) than this page reads. Reload the page.`);
		else {
			if (!nav.firstChild) {
				nav.append(el('a', { href: '#' }, 'Picks'), ...LISTS.filter(([k]) => k === 'new' ? index.shaders > 0 : index.groups[k] > 0).map(([k, name]) => el('a', { href: listHash(k) }, name)));
				form.hidden = false;
				if (index.moved) $('footer p').append(' ', outside(index.moved, 'This gallery has moved.'));
			}
			view = r.view === 'picks' ? picks(index) : r.view === 'list' ? await list(r) : r.view === 'search' ? await search(r) : await shader(r, tapped !== null);
		}
	} catch {
		view = message('This did not load', 'Check your connection, then try again.', el('button', { type: 'button', onclick: () => show(false) }, 'Try again'));
	}
	if (mine !== turn || !view) return;   // another address was asked for meanwhile
	const { title, nodes, hero, shown: whenShown } = view;

	const put = () => {
		halt();   // again: Run may have been pressed in the old view while this one was loading
		main.replaceChildren(...nodes.filter(node => node !== null));
		main.removeAttribute('aria-busy');
		document.body.dataset.view = r.view;
		document.title = title ? `${title} · Community shaders` : 'Community shaders';
		if (r.view !== 'search') input.value = ''; else if (document.activeElement !== input) input.value = r.words;
		names();
		if (!moved) return;
		const opened = now && !byLink ? [...main.querySelectorAll<HTMLElement>('.entry a')].find(a => a.getAttribute('href') === now?.hash) : null;
		if (document.activeElement !== input && now) (opened || $('h1')).focus({ preventScroll: true });
		scrollTo(0, byLink || !now ? 0 : scrolled.get(hash) || 0);
	};
	const image = tapped && tapped.querySelector('img');
	if (hero && image && image.isConnected && document.startViewTransition && !still.matches) {
		// The picture that was tapped becomes the stage.
		image.style.viewTransitionName = 'shader';
		const t = document.startViewTransition(() => { image.style.viewTransitionName = ''; put(); hero.style.viewTransitionName = 'shader'; });
		t.finished.finally(() => { hero.style.viewTransitionName = ''; });
		await t.updateCallbackDone;
	} else put();
	const name = r.view === 'picks' ? 'Picks' : r.view === 'search' ? 'the search' : title;
	now = { view: r.view, hash, name };
	if (mine === turn) whenShown?.();
}

document.addEventListener('click', e => {
	const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
	if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
	followed = true;
	if (a.closest('.entry')) tap = a;
	if ((a.getAttribute('href') || '#') === (location.hash || '#')) { e.preventDefault(); followed = false; tap = null; scrollTo(0, 0); }   // it is shown already
});
addEventListener('hashchange', () => show(true));
addEventListener('pagehide', halt);

// Every letter searches; a search is one step of the history, however long it was typed.
input.addEventListener('input', () => {
	const hash = `#search:${encodeURIComponent(input.value)}`;
	shown = 1;
	if (route().view === 'search') { history.replaceState(null, '', hash); if (now) now.hash = hash; show(false); }
	else { followed = true; location.hash = hash; }
});
form.addEventListener('submit', e => { e.preventDefault(); input.blur(); });

show(true);
