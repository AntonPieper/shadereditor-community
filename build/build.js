'use strict';
// The build: authors.md and picks.md in, a site and versions.json out.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseAuthors } = require('./authors');
const { buildAuthor, keepOld } = require('./author');
const { Chrome } = require('./chrome');
const { GROUPS } = require('./groups');
const { resolvePicks } = require('./picks');
const { Previous, Site, readVersions, formatVersions, writeSite, prune } = require('./store');
const { writePage } = require('./gallery');
const { readTalk, take } = require('./talk');
const { oneLine } = require('./text');

/**
 * opts: authorsFile, picksFile, versionsFile (read; written unless `only`), out, previous (a folder, or none),
 * atMost (shaders drawn in this run), only (the text of the lines of authors.md to build, and nothing else),
 * repository (the https address of the list's own repository, which the page links to; none: no link),
 * talk (where the likes and comments are: an https address or a file; none, or unreadable: the counts stay as they are),
 * work (where clones go), chrome, branches, log, today (YYYY-MM-DD, UTC: the day `since` and `changed` are;
 * default today).
 * Returns { entries, refused: [{ author, id, why }], problems: [{ who, why }], notes, drawn, reused, deferred,
 * authors: {name: status} }. Problems are what is wrong with an author's line or an author's repository.
 * Everything that goes to `log` is one line (oneLine): it is where strangers' words are written out.
 */
async function build(opts) {
	const say = opts.log || (() => { });
	const log = m => say(oneLine(m));
	const today = opts.today || new Date().toISOString().slice(0, 10);
	if (!/^\d{4}-\d\d-\d\d$/.test(today)) throw new Error('--today is a day: YYYY-MM-DD');
	const report = { refused: [], problems: [], notes: [], drawn: 0, reused: 0, deferred: 0, authors: {} };
	const text = fs.readFileSync(opts.authorsFile, 'utf8');
	const { authors: all, problems } = parseAuthors(text);
	for (const p of problems) log(p);
	let authors = all;
	if (opts.only !== undefined) {   // a proposed change: only what is wrong with the changed lines is the proposal's
		const lines = opts.only.split(/\r?\n/);
		const mine = parseAuthors(opts.only);
		for (const p of mine.problems) {
			const m = /^authors\.md:(\d+): (.*)$/.exec(p);
			report.problems.push({ who: `\`${(lines[m[1] - 1] || '').trim()}\``, why: m[2] });
		}
		const names = new Set(mine.authors.map(a => `${a.name} ${a.address}`));
		authors = all.filter(a => names.has(`${a.name} ${a.address}`));
		for (const a of mine.authors) if (!authors.some(x => x.name === a.name && x.address === a.address)) report.problems.push({ who: `\`- [${a.name}](${a.address})\``, why: `the name "${a.name}" is taken by an earlier line` });
	} else for (const p of problems) report.problems.push({ who: 'authors.md', why: p });
	const versions = readVersions(opts.versionsFile);
	if (opts.only === undefined) {   // what is not on the list any more goes, with all that hung on it
		const names = new Set(all.map(a => a.name));
		for (const n of Object.keys(versions.authors)) if (!names.has(n)) delete versions.authors[n];
		for (const id of Object.keys(versions.shaders)) if (!names.has(versions.shaders[id].author)) delete versions.shaders[id];
	}
	const previous = new Previous(opts.previous);
	if (opts.previous && path.resolve(opts.previous) === path.resolve(opts.out)) throw new Error('--out and --previous are the same folder');
	emptyOut(opts.out);
	const site = new Site(opts.out, previous);
	const work = opts.work || fs.mkdtempSync(path.join(os.tmpdir(), 'community-work-'));
	const chrome = opts.chrome || new Chrome();
	const ctx = {
		versions, previous, site, chrome, work, log, today, branches: opts.branches, budget: { left: opts.atMost ?? Infinity },
		get drawn() { return report.drawn; }, set drawn(n) { report.drawn = n; },
		get reused() { return report.reused; }, set reused(n) { report.reused = n; },
		get deferred() { return report.deferred; }, set deferred(n) { report.deferred = n; },
		refuse: (id, why) => { report.refused.push({ author: id.split('/')[0], id: oneLine(id), why: oneLine(why) }); log(`refused ${id}: ${why}`); },
		problem: (name, why) => report.problems.push({ who: `**${name}**`, why: oneLine(why) }),
	};
	let entries = [];
	try {
		for (const a of authors) {
			let r;
			try { r = await buildAuthor(a, ctx); }
			catch (e) { r = keepOld(a, ctx, 'failed', `an unforeseen fault (${String(e && e.message || e).split('\n')[0]}); nothing of this author was changed`); }
			report.authors[a.name] = r.status;
			entries.push(...r.entries);
		}
	} finally { chrome.close(); if (!opts.work) fs.rmSync(work, { recursive: true, force: true }); }
	if (opts.talk && opts.only === undefined) {
		try { take(versions.shaders, await readTalk(opts.talk)); }
		catch (e) { log(`the likes and comments could not be read (${e.message}); they stay as they were`); }
	}
	// What hangs on an id (since, counts, talk) is in versions.json, whoever built the entry.
	entries = entries.filter(e => versions.shaders[e.id]).map(e => {
		const r = versions.shaders[e.id];
		return { id: e.id, name: e.name, line: e.line, author: e.author, repository: e.repository, commit: e.commit, licence: e.licence, licenceText: e.licenceText,
			groups: e.groups, passes: e.passes, picture: e.picture, square: e.square, run: e.run || null, zip: e.zip,
			likes: r.likes, dislikes: r.dislikes, comments: r.comments, opens: r.opens, talk: r.talk, since: r.since, changed: r.changed };
	});
	const picksText = opts.picksFile && fs.existsSync(opts.picksFile) ? fs.readFileSync(opts.picksFile, 'utf8') : '';
	const ids = new Set(entries.map(e => e.id));
	const picks = resolvePicks(picksText, all, id => ids.has(id), report.notes);
	if (opts.only !== undefined) report.notes.length = 0;
	for (const n of report.notes) log(n);
	for (const id of Object.keys(versions.moved)) if (!ids.has(versions.moved[id]) && opts.only === undefined) delete versions.moved[id];
	writeSite(site, { entries, picks, groups: GROUPS, moved: versions.moved, authors: authors.map(a => a.name) });
	prune(site, entries);
	if (opts.only === undefined) writePage(site, opts.repository);
	if (opts.only === undefined && opts.versionsFile) fs.writeFileSync(opts.versionsFile, formatVersions(versions));
	if (report.deferred) log(`${report.deferred} shaders wait for the next run (at most ${opts.atMost} are drawn in one)`);
	report.entries = entries;
	return report;
}

/** `out` is emptied for the new site: only when it is empty or is a site of ours (it has our index.json). */
function emptyOut(out) {
	if (fs.existsSync(out)) {
		if (!fs.statSync(out).isDirectory()) throw new Error(`--out ${out} is a file`);
		if (fs.readdirSync(out).length && !isSite(path.join(out, 'index.json'))) {
			throw new Error(`--out ${out} is not empty and is not a site of this build (it has no index.json of ours): it would be emptied; name a folder that is new or empty`);
		}
	}
	fs.rmSync(out, { recursive: true, force: true });
}

function isSite(index) {
	try { const j = JSON.parse(fs.readFileSync(index, 'utf8')); return j.version === 1 && 'groups' in j && 'picks' in j && 'moved' in j; } catch (e) { return false; }
}

module.exports = { build };
