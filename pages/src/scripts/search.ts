// The search. Every letter searches, so what it finds is shown in the page that is open, under the address of the
// search's own page; a search is one step of the history, however long it was typed.
import type { SearchFile } from '../../../format/site.ts';
import { inside, SEARCH, searchAddress, shaderAddress, TOP } from '../addresses.ts';
import { counted, SITE_NAME } from '../words.ts';
import { find, make } from './elements.ts';
import { isReturn, keep, take } from './memory.ts';
import { halt } from './running.ts';
import { languageOf, tagsMeant } from './tags.ts';

/** So many results are shown, and as many more each time. */
const FOUND = 50;

type Row = Record<'id' | 'name' | 'line' | 'author' | 'square', string>;

interface Book {
	name: string;
	/** Author and name with a slash between, as an id has them, and the sentence. */
	everything: string;
	tags: string[];
	row: Row;
}

/** search.json: its shaders, and the names of the tags the app's table knows. */
interface Shelf {
	books: Book[];
	words: Record<string, string[]>;
}

const language = languageOf(navigator.language);

const main = find('main');
const form = find<HTMLFormElement>('form');
const input = find<HTMLInputElement>('input');
const { body } = document;

/** With or without accents, in small letters. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

let shelf: Promise<Shelf> | null = null;

/** search.json, read once; a reading that failed is tried again the next time. */
function books(): Promise<Shelf> {
	shelf ??= readBooks().catch(thrown => {
		shelf = null;
		throw thrown;
	});
	return shelf;
}

async function readBooks(): Promise<Shelf> {
	const answer = await fetch(`${TOP}search.json`);
	if (!answer.ok) throw new Error(`search.json: ${answer.status}`);
	const { fields, shaders, words = {} } = await answer.json() as SearchFile;
	const books = shaders.map(cells => {
		const cell = (field: keyof Row): string => String(cells[fields.indexOf(field)] ?? '');
		const row = { id: cell('id'), name: cell('name'), line: cell('line'), author: cell('author'), square: cell('square') };
		const tags = cells[fields.indexOf('tags')];
		return { name: plain(row.name), everything: plain(`${row.author}/${row.name} ${row.line}`), tags: Array.isArray(tags) ? tags : [], row };
	});
	return { books, words };
}

/** A shader that was found, and the tags it was found by, as the reader calls them. */
type Found = Row & { why: string };

/**
 * The shaders that have every word, in their name, sentence or author, or among their tags; a word that starts with #
 * only among their tags, and all the words together may be one tag ("ray marching"). Those first whose name begins
 * with the first one.
 */
function matching({ books, words }: Shelf, query: string): Found[] {
	const typed = query.trim().split(/\s+/);
	const text = typed.map(plain);
	const rank = ({ name }: Book): number => {
		if (name.startsWith(text[0] ?? '')) return 0;
		return text.every(word => name.includes(word)) ? 1 : 2;
	};
	return books.flatMap(book => {
		const meant = (word: string): string[] => tagsMeant(word, book.tags, words, language);
		const together = typed.length > 1 ? meant(query.trim()) : [];
		const byTag = typed.map(meant);
		const isFound = typed.every((word, i) => !word.startsWith('#') && book.everything.includes(text[i]!) || byTag[i]!.length || together.length);
		if (!isFound) return [];
		const names = byTag.flatMap(found => found.slice(0, 1));
		const why = [...new Set(names.length ? names : together.slice(0, 1))].map(name => `#${name}`).join(' ');
		return [{ rank: rank(book), found: { ...book.row, why } }];
	}).sort((a, b) => a.rank - b.rank).map(({ found }) => found);
}

const heading = (text: string) => make('h1', { tabIndex: -1 }, text);
const status = (text: string) => make('p', { role: 'status' }, text);

function entry({ id, name, line, author, square, why }: Found): HTMLElement {
	const said = [why, line].filter(Boolean).join(' · ');
	const picture = make('img', { loading: 'lazy', decoding: 'async', alt: '', width: 144, height: 144, src: inside(square) ?? '' });
	return make('li', { className: 'entry' },
		make('a', { href: shaderAddress(id) }, picture, make('span', {}, name)),
		said ? make('p', {}, said) : null,
		make('p', { className: 'by' }, author));
}

interface View {
	title: string;
	nodes: Node[];
}

async function viewOf(query: string, most: number): Promise<View> {
	if (!query.trim()) return { title: 'Search', nodes: [heading('Search'), make('p', {}, 'Type a name, an author, or what a shader shows.')] };
	const found = matching(await books(), query);
	const title = `Search: ${query.trim()}`;
	if (!found.length) {
		return { title, nodes: [heading(`Nothing found for “${query.trim()}”`), status('Try one word, or part of one. The lists above sort shaders by what they answer to.')] };
	}
	const nodes = [heading(`“${query.trim()}”`), status(counted(found.length, 'shader')), make('ul', { className: 'found' }, ...found.slice(0, most).map(entry))];
	if (found.length > most) {
		const more = make('button', { type: 'button', onclick: () => void search(query, most + FOUND) }, 'Show more');
		nodes.push(make('div', { className: 'message' }, more));
	}
	return { title, nodes };
}

const failed = (query: string, most: number): View => ({
	title: 'This did not load',
	nodes: [heading('This did not load'), make('div', { className: 'message' },
		make('p', {}, 'Check your connection, then try again.'),
		make('button', { type: 'button', onclick: () => void search(query, most) }, 'Try again'))],
});

/** The page as it was before a search took its place. */
interface Covered {
	address: string;
	nodes: Node[];
	title: string;
	view: string | undefined;
	current: Element | null;
	top: number;
}

let covered: Covered | null = null;
/** The address is that of a search, whether or not it is shown already. */
let isSearching = location.pathname === SEARCH;
let turn = 0;

function cover(): void {
	const current = document.querySelector('header nav [aria-current]');
	covered = { address: location.href, nodes: [...main.childNodes], title: document.title, view: body.dataset.view, current, top: scrollY };
}

/** Show what `query` finds, at most `most`. What is there stays until then. */
async function search(query: string, most = FOUND): Promise<void> {
	const mine = ++turn;
	main.setAttribute('aria-busy', 'true');
	const { title, nodes } = await viewOf(query, most).catch(() => failed(query, most));
	if (mine !== turn) return;   // another search was asked for meanwhile, or none
	history.replaceState({ most }, '');
	const isFirst = body.dataset.view !== 'search';
	halt();   // Run may have been pressed while the search was loading
	main.replaceChildren(...nodes);
	main.removeAttribute('aria-busy');
	body.dataset.view = 'search';
	document.title = `${title} · ${SITE_NAME}`;
	covered?.current?.removeAttribute('aria-current');
	if (document.activeElement !== input) input.value = query;
	if (isFirst) scrollTo(0, 0);
}

/** Take the search away again. */
function uncover({ nodes, title, view, current, top }: Covered): void {
	turn++;
	isSearching = false;
	input.value = '';
	main.removeAttribute('aria-busy');
	if (body.dataset.view !== 'search') return;   // it was never shown
	main.replaceChildren(...nodes);
	body.dataset.view = view;
	document.title = title;
	current?.setAttribute('aria-current', 'page');
	if (document.activeElement !== input) find('h1').focus({ preventScroll: true });
	scrollTo(0, top);
}

const queryOf = (address: URL | Location): string => new URLSearchParams(address.search).get('q') ?? '';
const mostOf = (state: unknown): number => typeof state === 'object' && state !== null && 'most' in state && typeof state.most === 'number' ? state.most : FOUND;

input.addEventListener('input', () => {
	const address = searchAddress(input.value);
	if (isSearching) history.replaceState(null, '', address);
	else {
		cover();
		halt();
		history.pushState(null, '', address);
		isSearching = true;
	}
	void search(input.value);
});
form.addEventListener('submit', event => {
	event.preventDefault();
	input.blur();
});

addEventListener('popstate', event => {
	if (location.pathname === SEARCH) {
		if (!isSearching) cover();
		isSearching = true;
		void search(queryOf(location), mostOf(event.state));
	} else if (isSearching) {
		if (covered?.address === location.href) uncover(covered);
		else location.reload();   // the page the search was typed in is not here any more
	}
});

// The page of the search itself.
if (isSearching) {
	addEventListener('pagehide', () => keep('scrolled', { address: location.href, top: scrollY }));
	const left = isReturn() ? take('scrolled') : null;
	const query = queryOf(location);
	if (query) void search(query, mostOf(history.state)).then(() => { if (left?.address === location.href) scrollTo(0, left.top); });
}
form.hidden = false;
