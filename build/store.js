'use strict';
// What the build keeps and what it writes: versions.json (what was last good, and what hangs on a
// shader's id), the site as it was (--previous), and the site that comes out (--out): index.json,
// lists/, search.json, moved-ids.json (the page is gallery.js's) and the files they point to.
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- versions.json
// { version, authors: {name: {address, commit, checks}}, shaders: {id: {...}}, moved: {old: new} }.
// One line for each author and each shader, keys sorted: a commit of the file shows what changed.

const emptyVersions = () => ({ version: 1, authors: {}, shaders: {}, moved: {} });

const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));

function formatVersions(v) {
	const section = (name, o) => `"${name}": {\n${Object.keys(o).sort().map(k => `${JSON.stringify(k)}: ${JSON.stringify(sorted(o[k]))}`).join(',\n')}${Object.keys(o).length ? '\n' : ''}}`;
	const moved = `"moved": {\n${Object.keys(v.moved).sort().map(k => `${JSON.stringify(k)}: ${JSON.stringify(v.moved[k])}`).join(',\n')}${Object.keys(v.moved).length ? '\n' : ''}}`;
	return `{\n"version": 1,\n${section('authors', v.authors)},\n${section('shaders', v.shaders)},\n${moved}\n}\n`;
}

function readVersions(file) {
	if (!file || !fs.existsSync(file)) return emptyVersions();
	const v = JSON.parse(fs.readFileSync(file, 'utf8'));
	return { ...emptyVersions(), ...v };
}

// ---------------------------------------------------------------- the site as it was
const PAGE = 50;

class Previous {
	constructor(dir) { this.dir = dir || null; this.cache = new Map(); }

	exists(rel) { return !!this.dir && fs.existsSync(path.join(this.dir, rel)); }

	json(rel) { try { return JSON.parse(fs.readFileSync(path.join(this.dir, rel), 'utf8')); } catch (e) { return null; } }

	/** The entries of an author as the previous site lists them, in order; [] when they cannot be read. */
	entries(author) {
		if (!this.dir) return [];
		if (this.cache.has(author)) return this.cache.get(author);
		const out = [];
		for (let n = 1, pages = 1; n <= pages; n++) {
			const page = this.json(`lists/${listName('by-' + author, n)}`);
			if (!page || !Array.isArray(page.shaders)) { out.length = 0; break; }
			pages = page.pages; out.push(...page.shaders);
		}
		this.cache.set(author, out);
		return out;
	}

	/** Whether every file an entry points to is there. */
	complete(entry) { return filesOf(entry).every(f => this.exists(f)); }
}

const filesOf = e => [e.picture, e.square, e.run, e.zip.url, e.licenceText].filter(Boolean);   // `run`: not in entries older than it

// ---------------------------------------------------------------- the site that comes out
const listName = (key, n) => `${key}-${n}.json`;

class Site {
	constructor(dir, previous) { this.dir = dir; this.previous = previous; fs.mkdirSync(dir, { recursive: true }); }

	write(rel, data) {
		const f = path.join(this.dir, rel);
		fs.mkdirSync(path.dirname(f), { recursive: true });
		fs.writeFileSync(f, data);
	}

	/** Bring files of an entry (all, or the named fields) from the previous site. */
	adopt(entry, fields) {
		for (const rel of fields ? fields.map(f => entry[f]) : filesOf(entry)) {
			const to = path.join(this.dir, rel);
			if (fs.existsSync(to)) continue;
			fs.mkdirSync(path.dirname(to), { recursive: true });
			fs.copyFileSync(path.join(this.previous.dir, rel), to);
		}
	}
}

/** `new` and `popular`: newest first, and no author fills a row: after three in a row of one author
 * the next entry of another author goes first when there is one. Ties: `since`, `changed`, then id. */
function spread(entries, byLikes) {
	const order = [...entries].sort((a, b) => (byLikes ? b.likes - a.likes : 0) || b.since.localeCompare(a.since) || b.changed.localeCompare(a.changed) || a.id.localeCompare(b.id));
	const out = [];
	while (order.length) {
		const n = out.length;
		const full = n >= 3 && out[n - 1].author === out[n - 2].author && out[n - 2].author === out[n - 3].author;
		const i = full ? order.findIndex(e => e.author !== out[n - 1].author) : 0;
		out.push(...order.splice(i < 0 ? 0 : i, 1));
	}
	return out;
}

const line = e => JSON.stringify(e);

function pages(site, key, entries) {
	const total = entries.length, count = Math.ceil(total / PAGE);
	for (let n = 1; n <= count; n++) {
		const chunk = entries.slice((n - 1) * PAGE, n * PAGE);
		site.write(`lists/${listName(key, n)}`, `{"list":${JSON.stringify(key)},"page":${n},"pages":${count},"total":${total},"shaders":[\n${chunk.map(line).join(',\n')}\n]}\n`);
	}
	return count;
}

/**
 * Write the whole site for `entries` (in the order of authors.md and of each README), the `picks` (an
 * array of { heading, ids }), `groups` (the names, in order) and the `moved` ids.
 * Returns what it wrote, with sizes.
 */
function writeSite(site, { entries, picks, groups, moved, authors }) {
	const byId = new Map(entries.map(e => [e.id, e]));
	const counts = Object.fromEntries(groups.map(g => [g, entries.filter(e => e.groups.includes(g)).length]));
	const fresh = spread(entries, false), popular = spread(entries, true);
	pages(site, 'new', fresh); pages(site, 'popular', popular);
	for (const g of groups) pages(site, g, spread(entries.filter(e => e.groups.includes(g)), true));
	for (const a of authors) pages(site, `by-${a}`, entries.filter(e => e.author === a));
	const index = {
		version: 1, moved: null, shaders: entries.length, authors: new Set(entries.map(e => e.author)).size, page: PAGE,
		groups: counts,
		picks: picks.map(p => ({ heading: p.heading, shaders: p.ids.map(id => byId.get(id)).filter(Boolean) })).filter(p => p.shaders.length),
	};
	const picksText = `[\n${index.picks.map(p => `{"heading":${JSON.stringify(p.heading)},"shaders":[\n${p.shaders.map(line).join(',\n')}\n]}`).join(',\n')}\n]`;
	site.write('index.json', `{"version":1,"moved":null,"shaders":${index.shaders},"authors":${index.authors},"page":${PAGE},\n"groups":${JSON.stringify(counts)},\n"picks":${picksText}}\n`);
	const search = [...entries].sort((a, b) => a.id.localeCompare(b.id)).map(e => [e.id, e.name, e.line, e.author, e.square]);
	site.write('search.json', `{"version":1,"fields":["id","name","line","author","square"],"shaders":[\n${search.map(s => JSON.stringify(s)).join(',\n')}\n]}\n`);
	site.write('moved-ids.json', `${JSON.stringify({ version: 1, moved: sorted(moved) }, null, 1)}\n`);
}

/** Delete the pictures, runs, ZIPs and licence texts of the site that no entry points to (what a failed author left behind). */
function prune(site, entries) {
	const used = new Set(entries.flatMap(filesOf));
	for (const d of ['pictures', 'runs', 'zips', 'licences']) {
		const dir = path.join(site.dir, d);
		if (!fs.existsSync(dir)) continue;
		for (const f of fs.readdirSync(dir)) if (!used.has(`${d}/${f}`)) fs.rmSync(path.join(dir, f), { force: true });
	}
}

module.exports = { emptyVersions, prune, formatVersions, readVersions, Previous, Site, writeSite, spread, filesOf, PAGE };
