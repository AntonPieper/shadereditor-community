'use strict';
// The build: authors.md and picks.md in, a site and versions.json out.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseAuthors } = require('./authors');
const { buildAuthor } = require('./author');
const { Chrome } = require('./chrome');
const { GROUPS } = require('./groups');
const { resolvePicks } = require('./picks');
const { Previous, Site, readVersions, formatVersions, writeSite } = require('./store');

/**
 * opts: authorsFile, picksFile, versionsFile (read; written unless `only`), out, previous (a folder, or none),
 * atMost (shaders drawn in this run), only (the text of the lines of authors.md to build, and nothing else),
 * work (where clones go), chrome, branches, log.
 * Returns { entries, refused: [{ author, id, why }], notes, drawn, reused, deferred, authors: {name: status} }.
 */
async function build(opts) {
	const log = opts.log || (() => { });
	const { authors: all, problems } = parseAuthors(fs.readFileSync(opts.authorsFile, 'utf8'));
	for (const p of problems) log(p);
	let authors = all;
	if (opts.only !== undefined) {
		const names = new Set(parseAuthors(opts.only).authors.map(a => `${a.name} ${a.address}`));
		authors = all.filter(a => names.has(`${a.name} ${a.address}`));
	}
	const versions = readVersions(opts.versionsFile);
	if (opts.only === undefined) {   // what is not on the list any more goes, with all that hung on it
		const names = new Set(all.map(a => a.name));
		for (const n of Object.keys(versions.authors)) if (!names.has(n)) delete versions.authors[n];
		for (const id of Object.keys(versions.shaders)) if (!names.has(versions.shaders[id].author)) delete versions.shaders[id];
	}
	const previous = new Previous(opts.previous);
	if (opts.previous && path.resolve(opts.previous) === path.resolve(opts.out)) throw new Error('--out and --previous are the same folder');
	fs.rmSync(opts.out, { recursive: true, force: true });
	const site = new Site(opts.out, previous);
	const work = opts.work || fs.mkdtempSync(path.join(os.tmpdir(), 'community-work-'));
	const chrome = opts.chrome || new Chrome();
	const report = { refused: [], notes: [], drawn: 0, reused: 0, deferred: 0, authors: {} };
	const ctx = {
		versions, previous, site, chrome, work, log, branches: opts.branches, budget: { left: opts.atMost ?? Infinity },
		get drawn() { return report.drawn; }, set drawn(n) { report.drawn = n; },
		get reused() { return report.reused; }, set reused(n) { report.reused = n; },
		get deferred() { return report.deferred; }, set deferred(n) { report.deferred = n; },
		refuse: (id, why) => { report.refused.push({ author: id.split('/')[0], id, why }); log(`refused ${id}: ${why}`); },
	};
	let entries = [];
	try {
		for (const a of authors) {
			const r = await buildAuthor(a, ctx);
			report.authors[a.name] = r.status;
			entries.push(...r.entries);
		}
	} finally { chrome.close(); if (!opts.work) fs.rmSync(work, { recursive: true, force: true }); }
	// What hangs on an id (since, counts, talk) is in versions.json, whoever built the entry.
	entries = entries.map(e => {
		const r = versions.shaders[e.id];
		return { id: e.id, name: e.name, line: e.line, author: e.author, repository: e.repository, commit: e.commit, licence: e.licence, licenceText: e.licenceText,
			groups: e.groups, passes: e.passes, picture: e.picture, square: e.square, zip: e.zip,
			likes: r.likes, dislikes: r.dislikes, comments: r.comments, opens: r.opens, talk: r.talk, since: r.since, changed: r.changed };
	});
	const picksText = opts.picksFile && fs.existsSync(opts.picksFile) ? fs.readFileSync(opts.picksFile, 'utf8') : '';
	const ids = new Set(entries.map(e => e.id));
	const picks = resolvePicks(picksText, all, id => ids.has(id), report.notes);
	if (opts.only !== undefined) report.notes.length = 0;
	for (const n of report.notes) log(n);
	for (const id of Object.keys(versions.moved)) if (!ids.has(versions.moved[id]) && opts.only === undefined) delete versions.moved[id];
	writeSite(site, { entries, picks, groups: GROUPS, moved: versions.moved, authors: authors.map(a => a.name) });
	if (opts.only === undefined && opts.versionsFile) fs.writeFileSync(opts.versionsFile, formatVersions(versions));
	if (report.deferred) log(`${report.deferred} shaders wait for the next run (at most ${opts.atMost} are drawn in one)`);
	report.entries = entries;
	return report;
}

module.exports = { build };
