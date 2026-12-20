'use strict';
// One author, start to end: where the shaders are, which of them the README lists, what each is
// held against, and what comes out. An author whose commit is the one built before, by the same
// checks, costs one question to the host; a shader whose files are the ones built before costs
// no drawing; a shader that is refused keeps its last good version; one that is renamed keeps its past.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { resolveAddress } = require('./authors');
const { fetchRepository, remoteHead, dropGit, renames } = require('./fetch');
const { Sandbox } = require('./sandbox');
const { sections, HEAD } = require('./readme');
const { loadShader, nameProblem } = require('./project');
const { findLicence } = require('./licence');
const { makeZip, namesProblem } = require('./zip');
const { groupsOf } = require('./groups');
const { problem, tidy } = require('./text');
const checks = require('./checks');
const { Timeout } = require('./chrome');

const MOST_SHADERS = 200;
const MOST_HANGS = 3;   // shaders of one author that do not finish, before the rest of its undrawn ones is not tried
const NAME_MAX = 48, LINE_MAX = 140, ID_MAX = 100;

const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const slug = id => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'shader';

/**
 * `wallpaper` (FORMAT.md): the author says it, the code only checks it. A shader is one when it stands under
 * a heading of its README that has the word "wallpaper" in it (`wanted`), and the rule does not object (`calm`):
 * no camera and no microphone; it shows something with no finger on it, and a finger does not change the
 * picture much; and it is cheap, which cannot be measured here (README.md, BUILD.md), so it is told by what it
 * asks of the phone every frame: at most four passes.
 */
const MOST_WALLPAPER_PASSES = 4;
const wanted = heading => /wallpaper/i.test(heading || '');
function calm(uses, passes, r) {
	return !uses.has('cameraBack') && !uses.has('cameraFront') && !uses.has('micAmplitude') && r.restShows && !r.touchDriven && passes <= MOST_WALLPAPER_PASSES;
}

/** The candidates of a folder's README: the shaders it lists, in order, as { entry, rel, idPath, name, line } or { refused }. */
function candidates(sb, folderEntries, text) {
	const names = new Set(folderEntries);
	const out = [];
	for (const section of sections(text, names)) {
		for (const e of section.entries) {
			let rel = null, idPath = null;
			try {
				if (/\.frag$/i.test(e.entry) && sb.kind(e.entry) === 'file') { rel = e.entry; idPath = e.entry.replace(/\.frag$/i, ''); }
				else if (sb.kind(e.entry) === 'folder' && sb.kind(`${e.entry}/main.frag`) === 'file') { rel = `${e.entry}/main.frag`; idPath = e.entry; }
				else continue;   // not a shader: not listed, and no error
			} catch (err) { out.push({ entry: e.entry, idPath: e.entry.replace(/\.frag$/i, ''), refused: err.message }); continue; }
			out.push({ entry: e.entry, rel, idPath: idPath.normalize('NFC'), text: e.text, line: e.line, heading: section.heading });
		}
	}
	return out;
}

/**
 * Everything about a candidate that needs no drawing, or why it is refused. Returns { refused } or
 * { shader } with id, name, line, rel, files (Map path -> Buffer, zip order not yet), load, licence.
 */
function prepare(author, c, repo, folder, sb, seen) {
	if (c.refused) return { refused: c.refused };
	let bad = nameProblem(c.entry) || problem(c.idPath, 'its file name', ID_MAX);
	const name = tidy(c.text) || c.idPath, line = c.line === null ? '' : tidy(c.line);
	bad = bad || problem(name, 'its name (the text of the link)', NAME_MAX) || (line && problem(line, 'its sentence (the text after the link)', LINE_MAX));
	if (bad) return { refused: bad };
	const id = `${author}/${c.idPath}`;
	if (seen.has(id.toLowerCase())) return { refused: `it has the same id as ${seen.get(id.toLowerCase())}; ids differ by more than case` };
	seen.set(id.toLowerCase(), c.entry);
	const load = loadShader(sb, c.rel);
	if (load.errors.length) {
		const e = load.errors.slice(0, 3).map(x => `${x.file || c.rel}${x.line ? ':' + x.line : ''}: ${x.message}`);
		return { refused: `${e.join('; ')}${load.errors.length > 3 ? ` (and ${load.errors.length - 3} more problems)` : ''}` };
	}
	const files = new Map();
	for (const f of load.files) files.set(f, sb.bytes(f));
	const lic = findLicence(repo, folder ? `${folder}/${c.rel}` : c.rel);
	if (lic.problem) return { refused: `no licence: ${lic.problem}` };
	const names = namesProblem([...files.keys(), ...(files.has('LICENSE') ? [] : ['LICENSE'])]);
	if (names) return { refused: `its ZIP could not be imported by the app: ${names}` };
	if (!files.has('LICENSE')) files.set('LICENSE', Buffer.from(lic.text, 'utf8'));
	return { shader: { id, name, line, rel: c.rel, entry: c.entry, files, load, licence: lic } };
}

/**
 * Build one author. `ctx`: { versions, previous, site, chrome, today, budget: {left}, log(msg), problem(name, why),
 * refuse(id, why), work }. Returns { status: 'built'|'same'|'failed'|'gone', entries, complete }.
 *
 * An author's result is worked out completely first; only then are its records, moves and entries
 * written, together (apply). What fails on the way, even by a fault nobody foresaw, leaves versions
 * as they were (see keepOld).
 */
async function buildAuthor(a, ctx) {
	const say = m => ctx.log(`${a.name}: ${m}`);
	const rec = ctx.versions.authors[a.name];
	if (rec) rec.address = a.address; else ctx.versions.authors[a.name] = { address: a.address, commit: null, checks: null };   // listed, nothing built yet

	const where = resolveAddress(a.address, ctx.branches);
	if (where.error) return keepOld(a, ctx, 'failed', `the address is refused: ${where.error}`);
	let head;
	try { head = remoteHead(where.clone, where.branch); } catch (e) { return keepOld(a, ctx, 'gone', `the repository cannot be reached (${String(e.message).split('\n')[0]})`); }

	// The same commit by the same checks: nothing to do.
	if (rec && rec.commit === head && rec.checks === checks.CHECKS) {
		const entries = ownEntries(a, ctx);
		if (entries.length && entries.length === Object.keys(ctx.versions.shaders).filter(id => ctx.versions.shaders[id].author === a.name).length) {
			for (const e of entries) ctx.site.adopt(e);
			ctx.reused += entries.length;
			say(`commit ${head.slice(0, 8)} is the one built before: taken over, ${entries.length} shaders`);
			return { status: 'same', entries, complete: true };
		}
	}

	const dir = path.join(ctx.work, a.name);
	fs.rmSync(dir, { recursive: true, force: true });
	let got;
	try { got = fetchRepository(where.clone, where.branch, dir); } catch (e) { return keepOld(a, ctx, 'gone', `the repository cannot be cloned (${e.message})`); }
	try {
		return await fromClone(a, where, got, dir, ctx, say);
	} finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** The entries the previous site has of an author that still have a record and all their files. */
const ownEntries = (a, ctx) => ctx.previous.entries(a.name).filter(e => ctx.versions.shaders[e.id] && ctx.versions.shaders[e.id].author === a.name && ctx.previous.complete(e));

/**
 * The author could not be built (or not this time): what the previous site has of them stays, with
 * its records, and the sentence goes to the log and to the problems of the run.
 */
function keepOld(a, ctx, status, why) {
	const entries = ownEntries(a, ctx);
	ctx.problem(a.name, why);
	ctx.log(`${a.name}: ${why}${entries.length ? `; keeping its ${entries.length} shaders as they were` : ''}`);
	for (const e of entries) ctx.site.adopt(e);
	return { status, entries, complete: false };
}

/** Where old goes to new: what pointed at old now points at new, and new is no longer moved from. */
function recordMove(moved, from, to) {
	for (const k of Object.keys(moved)) if (moved[k] === from) moved[k] = to;
	delete moved[to];
	moved[from] = to;
	for (const k of Object.keys(moved)) if (k === moved[k]) delete moved[k];
}

async function fromClone(a, where, got, dir, ctx, say) {
	const { commit } = got;
	const repo = new Sandbox(dir);
	let sb;
	try {
		if (where.folder && repo.kind(where.folder) !== 'folder') return keepOld(a, ctx, 'failed', `the folder "${where.folder}" is not in the repository at commit ${commit.slice(0, 8)}`);
		sb = new Sandbox(repo.abs(where.folder));
	} catch (e) { return keepOld(a, ctx, 'failed', e.message); }
	const folderEntries = sb.list('');
	const readmes = folderEntries.filter(n => /^readme\.md$/i.test(n)).sort((x, y) => (x === 'README.md' ? -1 : y === 'README.md' ? 1 : 0));
	if (!readmes.length) return keepOld(a, ctx, 'failed', 'there is no README.md in the folder, and only a README lists shaders');
	let text;
	try { sb.kind(readmes[0]); text = new TextDecoder('utf-8').decode(sb.bytes(readmes[0], HEAD)); } catch (e) { return keepOld(a, ctx, 'failed', `README.md cannot be read: ${e.message}`); }
	const cands = candidates(sb, folderEntries, text);
	if (!cands.length) return keepOld(a, ctx, 'failed', 'its README.md lists no shader: a list line "- [Name](Shader.frag) One sentence" whose link leads to a .frag or to a folder with a main.frag');
	if (cands.length > MOST_SHADERS) return keepOld(a, ctx, 'failed', `its README lists ${cands.length} shaders; at most ${MOST_SHADERS} are taken from one author`);

	// What needs no drawing.
	const seen = new Map(), prepared = [], refused = [];
	for (const c of cands) {
		const r = prepare(a.name, c, repo, where.folder, sb, seen);
		if (r.refused) { refused.push({ id: `${a.name}/${c.idPath || c.entry}`, why: r.refused }); } else prepared.push({ ...r.shader, heading: c.heading });
	}

	// A shader that was listed and is gone, and one that is new, may be one that was moved or renamed:
	// git says so (`git diff -M` between the commit it was built at and this one, on the file that runs).
	const idOf = c => `${a.name}/${c.idPath || c.entry}`;
	const listed = new Set(cands.map(idOf));
	const mine = Object.keys(ctx.versions.shaders).filter(id => ctx.versions.shaders[id].author === a.name);
	const gone = mine.filter(id => !listed.has(id));
	const fresh = prepared.filter(s => !ctx.versions.shaders[s.id]);
	const carried = new Map();   // new id -> old id
	if (gone.length && fresh.length) {
		const moves = new Map();
		for (const id of gone) {
			const r = ctx.versions.shaders[id];
			if (!r.file || r.commit === commit) continue;
			if (!moves.has(r.commit)) moves.set(r.commit, renames(dir, r.commit));
			const to = moves.get(r.commit).get(r.file);
			const s = to && fresh.find(f => repoPath(where, f.rel) === to && !carried.has(f.id));
			if (s) carried.set(s.id, id);
		}
	}
	dropGit(dir);

	// Now each, in the README's order: taken over, drawn, kept as it was, or refused. Nothing of
	// versions is touched: what is to be written is collected in `tx`.
	const tx = { shaders: new Map(), drop: new Set(), moves: [] };
	const kept = new Set();            // ids whose last good version stays
	const out = [];                    // [position, entry]
	const position = new Map(cands.map((c, i) => [idOf(c), i]));
	let complete = true, hung = 0;
	const previousEntries = new Map(ctx.previous.entries(a.name).map(e => [e.id, e]));
	const keep = (id, at) => {
		const e = previousEntries.get(id);
		if (!e || !ctx.versions.shaders[id] || !ctx.previous.complete(e)) return null;
		ctx.site.adopt(e); kept.add(id); out.push([at, e]); return e;
	};
	for (const s of prepared) {
		const oldId = carried.get(s.id);
		const at = position.get(s.id);
		const prev = ctx.versions.shaders[s.id] || (oldId && ctx.versions.shaders[oldId]) || null;   // the past of this id, or of the one it was
		const zip = makeZip(s.files, (prev && prev.since) || ctx.today);
		const sha = sha256(zip);
		const was = previousEntries.get(oldId || s.id);
		const stays = oldId || s.id;       // under which id the last good version is kept
		let drawn;
		if (prev && prev.sha256 === sha && prev.checks === checks.CHECKS && typeof prev.calm === 'boolean' && was && ctx.previous.complete(was)) {
			ctx.site.adopt(was, ['picture', 'square', 'run']);
			drawn = { groups: was.groups.filter(g => g !== 'wallpaper'), calm: prev.calm, passes: was.passes, picture: was.picture, square: was.square, run: was.run };
			ctx.reused++;
		} else if (hung >= MOST_HANGS) {
			refused.push({ id: s.id, why: `not drawn: three shaders of this author did not finish drawing, so the rest of its shaders is not tried in this run; make those finish and it is looked at again` });
			keep(stays, at);
			continue;
		} else if (ctx.budget.left <= 0) {
			complete = false;
			ctx.deferred++;
			keep(stays, at);
			continue;
		} else {
			ctx.budget.left--;
			ctx.drawn++;
			drawn = await draw(s, sha, ctx);
			if (drawn.hung) hung++;
			if (drawn.refused) { refused.push({ id: s.id, why: drawn.refused }); keep(stays, at); continue; }
			if (drawn.unfinished) {
				// A fault of ours, not of the shader: no verdict, the last good version stays, and the next run looks again.
				complete = false;
				say(`${s.id} could not be drawn (${drawn.unfinished}); it keeps its last good version and is tried again in the next run`);
				keep(stays, at);
				continue;
			}
		}
		const groups = wanted(s.heading) && drawn.calm ? [...drawn.groups, 'wallpaper'] : drawn.groups;
		const { entry, record } = finish(a, where, s, sha, zip, { ...drawn, groups }, commit, prev, ctx);
		tx.shaders.set(s.id, record);
		if (oldId) { tx.drop.add(oldId); tx.moves.push([oldId, s.id]); say(`${oldId} is now ${s.id}: its past goes with it`); }
		out.push([at, entry]);
	}
	// A refused shader keeps its last good version, when there is one.
	for (const r of refused) if (!kept.has(r.id)) keep(r.id, position.get(r.id) ?? 1e9);
	for (const r of refused) { ctx.refuse(r.id, r.why); if (kept.has(r.id)) say(`${r.id} is refused now and keeps its last good version`); }
	// What is no longer listed goes, with its record, unless its last good version is what stays.
	for (const id of mine) if (!listed.has(id) && !kept.has(id)) tx.drop.add(id);
	// A kept shader that was renamed stands where its new name is listed.
	for (const [to, from] of carried) { const k = out.find(([, e]) => e.id === from); if (k) k[0] = position.get(to); }

	const entries = out.sort((x, y) => x[0] - y[0]).map(([, e]) => e);
	if (!entries.length && complete) return keepOld(a, ctx, 'failed', 'nothing in its README is accepted');
	apply(ctx, a, tx, complete ? { address: a.address, commit, checks: checks.CHECKS } : { address: a.address, commit: null, checks: null });
	return { status: 'built', entries, complete };
}

/** Write what an author's build found: records dropped and set, moves, the author's own record. All in one go. */
function apply(ctx, a, tx, author) {
	for (const id of tx.drop) delete ctx.versions.shaders[id];
	for (const [id, record] of tx.shaders) ctx.versions.shaders[id] = record;
	for (const [from, to] of tx.moves) recordMove(ctx.versions.moved, from, to);
	ctx.versions.authors[a.name] = author;
}

/**
 * Draw a shader: its checks and its pictures, written to the site. One of
 *   { refused }               what the shader does (does not compile, flat, flashes, ...),
 *   { refused, hung: true }   it does not finish (counted: three of these end the author's turn),
 *   { unfinished }            it could not be drawn for a reason that is not the shader's: Chrome died twice,
 *   { groups, calm, passes, picture, square, run }.
 */
async function draw(s, sha, ctx) {
	const { groups, uses } = groupsOf(s.load.code, s.load.passes);
	const usesTouch = groups.includes('touch');
	for (let attempt = 1; ; attempt++) {
		try {
			const r = await checks.inspect(ctx.chrome, s.load.job, usesTouch);
			if (r.refused) return { refused: r.refused };
			const shots = await checks.pictures(ctx.chrome, s.load.job, r.at, usesTouch);
			const base = `${slug(s.id)}-${sha.slice(0, 8)}`;
			const picture = `pictures/${base}.webp`, square = `pictures/${base}-sq.webp`, run = `runs/${base}.json`;
			ctx.site.write(picture, shots[0]); ctx.site.write(square, shots[1]);
			ctx.site.write(run, runFile(s.load.job));
			return { groups, calm: calm(uses, s.load.passes, r), passes: s.load.passes, picture, square, run };
		} catch (e) {
			if (e instanceof Timeout) return { hung: true, refused: `much too heavy: it does not finish drawing ${checks.SECONDS * checks.RATE} small pictures ${e.message.replace('did not finish ', '')}; on a phone it would hang` };
			if (e instanceof checks.Refusal) return { refused: e.message };
			if (attempt >= 2) return { unfinished: String(e.message).split('\n')[0] };   // the next call starts a fresh Chrome
		}
	}
}

/** What the gallery runs (FORMAT.md, runs/): the job that was drawn, without the map of its lines. */
function runFile(job) {
	const { passes, order, entry, images } = job;
	return JSON.stringify({ version: 1, passes, order, entry, images }) + '\n';
}

const repoPath = (where, rel) => (where.folder ? where.folder + '/' : '') + rel;

// The shader's entry, as every list shows it, and its record in versions.json (what hangs on its id).
function finish(a, where, s, sha, zip, drawn, commit, prev, ctx) {
	const zipUrl = `zips/${slug(s.id)}-${sha.slice(0, 8)}.zip`;
	ctx.site.write(zipUrl, zip);
	const licenceText = `licences/${s.licence.sha.slice(0, 12)}.txt`;
	ctx.site.write(licenceText, s.licence.text);
	const record = {
		author: a.name, commit, checks: checks.CHECKS, sha256: sha, file: repoPath(where, s.rel), calm: drawn.calm,
		since: (prev && prev.since) || ctx.today, changed: prev && prev.sha256 === sha ? prev.changed : ctx.today,
		likes: prev ? prev.likes : 0, dislikes: prev ? prev.dislikes : 0, comments: prev ? prev.comments : 0, opens: prev ? prev.opens : 0, talk: prev ? prev.talk : null,
	};
	const entry = {
		id: s.id, name: s.name, line: s.line, author: a.name, repository: a.address, commit,
		licence: s.licence.spdx, licenceText, groups: drawn.groups, passes: drawn.passes,
		picture: drawn.picture, square: drawn.square, run: drawn.run, zip: { url: zipUrl, bytes: zip.length, sha256: sha },
	};
	return { entry, record };
}

module.exports = { buildAuthor, keepOld, candidates, prepare, calm, wanted, recordMove, slug, MOST_SHADERS };
