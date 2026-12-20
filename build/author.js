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
const NAME_MAX = 48, LINE_MAX = 140, ID_MAX = 100;

const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const slug = id => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'shader';

/**
 * Whether a shader is a wallpaper (FORMAT.md): no camera or microphone; it shows something with no
 * finger on it, moving or resting, and a finger does not change the picture much; and it is cheap, which cannot be measured here
 * (a runner has no GPU and a software renderer's order of costs is not a phone's, see README.md): so it
 * is told by what it asks of the phone every frame, at most four passes.
 */
const MOST_WALLPAPER_PASSES = 4;
function isWallpaper(uses, passes, r) {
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
			out.push({ entry: e.entry, rel, idPath: idPath.normalize('NFC'), text: e.text, line: e.line });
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
 * Build one author. `ctx`: { versions, previous, site, chrome, today, budget: {left}, checks, log(msg), refuse(id, why), work }.
 * Returns { status: 'built'|'same'|'failed'|'gone', entries, complete, notes }.
 */
async function buildAuthor(a, ctx) {
	const say = m => ctx.log(`${a.name}: ${m}`);
	const rec = ctx.versions.authors[a.name];
	const old = () => ctx.previous.entries(a.name).filter(e => ctx.previous.complete(e));
	const keepOld = (status, why) => {
		const entries = old();
		say(`${why}${entries.length ? `; keeping its ${entries.length} shaders as they were` : ''}`);
		for (const e of entries) ctx.site.adopt(e);
		return { status, entries, complete: false };
	};
	ctx.versions.authors[a.name] = { address: a.address, commit: rec ? rec.commit : null, checks: rec ? rec.checks : null };

	const where = resolveAddress(a.address, ctx.branches);
	if (where.error) return keepOld('failed', `the address is refused: ${where.error}`);
	let head;
	try { head = remoteHead(where.clone, where.branch); } catch (e) { return keepOld('gone', `the repository cannot be reached (${String(e.message).split('\n')[0]})`); }

	// The same commit by the same checks: nothing to do.
	if (rec && rec.commit === head && rec.checks === checks.CHECKS) {
		const entries = old();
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
	try { got = fetchRepository(where.clone, where.branch, dir); } catch (e) { return keepOld('gone', `the repository cannot be cloned (${e.message})`); }
	try {
		return await fromClone(a, where, got, dir, ctx, keepOld, say);
	} finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function fromClone(a, where, got, dir, ctx, keepOld, say) {
	const { commit, date } = got;
	const repo = new Sandbox(dir);
	let sb;
	try {
		if (where.folder && repo.kind(where.folder) !== 'folder') return keepOld('failed', `the folder "${where.folder}" is not in the repository at commit ${commit.slice(0, 8)}`);
		sb = new Sandbox(repo.abs(where.folder));
	} catch (e) { return keepOld('failed', e.message); }
	const folderEntries = sb.list('');
	const readmes = folderEntries.filter(n => /^readme\.md$/i.test(n)).sort((x, y) => (x === 'README.md' ? -1 : y === 'README.md' ? 1 : 0));
	if (!readmes.length) return keepOld('failed', 'there is no README.md in the folder, and only a README lists shaders');
	let text;
	try { sb.kind(readmes[0]); text = new TextDecoder('utf-8').decode(sb.bytes(readmes[0], HEAD)); } catch (e) { return keepOld('failed', `README.md cannot be read: ${e.message}`); }
	const cands = candidates(sb, folderEntries, text);
	if (!cands.length) return keepOld('failed', 'its README.md lists no shader: a list line "- [Name](Shader.frag) One sentence" whose link leads to a .frag or to a folder with a main.frag');
	if (cands.length > MOST_SHADERS) return keepOld('failed', `its README lists ${cands.length} shaders; at most ${MOST_SHADERS} are taken from one author`);

	// What needs no drawing.
	const seen = new Map(), prepared = [], refused = [];
	for (const c of cands) {
		const r = prepare(a.name, c, repo, where.folder, sb, seen);
		if (r.refused) { refused.push({ id: `${a.name}/${c.idPath || c.entry}`, why: r.refused }); } else prepared.push(r.shader);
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
			const s = to && fresh.find(f => repoPath(where, f.rel) === to && ![...carried.keys()].includes(f.id));
			if (s) carried.set(s.id, id);
		}
	}
	dropGit(dir);
	for (const [to, from] of carried) {
		say(`${from} is now ${to}: its past goes with it`);
		ctx.versions.shaders[to] = { ...ctx.versions.shaders[from] };
		delete ctx.versions.shaders[from];
		ctx.versions.moved[from] = to;
		for (const k of Object.keys(ctx.versions.moved)) if (ctx.versions.moved[k] === from) ctx.versions.moved[k] = to;
	}

	// Now each, in the README's order: taken over, drawn, kept as it was, or refused.
	const entries = [];
	let complete = true;
	const previousEntries = new Map(ctx.previous.entries(a.name).map(e => [e.id, e]));
	const keep = id => { const e = previousEntries.get(id); if (e && ctx.previous.complete(e)) { ctx.site.adopt(e); return e; } return null; };
	for (const s of prepared) {
		const prev = ctx.versions.shaders[s.id];
		const zip = makeZip(s.files, (prev && prev.since) || date);
		const sha = sha256(zip);
		const was = previousEntries.get(carried.get(s.id) || s.id);
		let drawn;
		if (prev && prev.sha256 === sha && prev.checks === checks.CHECKS && was && ctx.previous.complete(was)) {
			ctx.site.adopt(was, ['picture', 'square']);
			drawn = { groups: was.groups, passes: was.passes, picture: was.picture, square: was.square };
			ctx.reused++;
		} else if (ctx.budget.left <= 0) {
			complete = false;
			ctx.deferred++;
			const e = keep(s.id);
			if (e) entries.push(e);
			continue;
		} else {
			ctx.budget.left--;
			ctx.drawn++;
			drawn = await draw(s, sha, ctx);
			if (drawn.refused) { refused.push({ id: s.id, why: drawn.refused }); continue; }
		}
		entries.push(finish(a, where, s, sha, zip, drawn, commit, date, prev, ctx));
	}
	// What is refused keeps its last good version, when there is one.
	for (const r of refused) {
		ctx.refuse(r.id, r.why);
		const e = keep(r.id);
		if (e) { entries.push(e); say(`${r.id} is refused now and keeps its last good version`); }
	}
	// What is no longer listed goes, with its record.
	for (const id of mine) if (!listed.has(id) && !carried.has(id)) delete ctx.versions.shaders[id];
	const order = new Map(cands.map((c, i) => [idOf(c), i]));
	entries.sort((x, y) => (order.get(x.id) ?? 1e9) - (order.get(y.id) ?? 1e9));
	if (!entries.length) return keepOld('failed', 'nothing in its README is accepted');
	ctx.versions.authors[a.name] = { address: a.address, commit: complete ? commit : null, checks: complete ? checks.CHECKS : null };
	return { status: 'built', entries, complete };
}

/** Draw a shader: its checks and its pictures, written to the site. { refused } or { groups, passes, picture, square }. */
async function draw(s, sha, ctx) {
	const { groups, uses } = groupsOf(s.load.code, s.load.passes);
	const usesTouch = groups.includes('touch');
	let r;
	try { r = await checks.inspect(ctx.chrome, s.load.job, usesTouch); }
	catch (e) {
		return { refused: e instanceof Timeout ? `much too heavy: it does not finish drawing ${checks.SECONDS * checks.RATE} small pictures ${e.message.replace('did not finish ', '')}; on a phone it would hang`
			: `it could not be drawn: ${e.message}` };
	}
	if (r.refused) return { refused: r.refused };
	let shots;
	try { shots = await checks.pictures(ctx.chrome, s.load.job, r.at, usesTouch); }
	catch (e) { return { refused: e.message }; }
	if (isWallpaper(uses, s.load.passes, r)) groups.push('wallpaper');
	const base = `${slug(s.id)}-${sha.slice(0, 8)}`;
	const picture = `pictures/${base}.webp`, square = `pictures/${base}-sq.webp`;
	ctx.site.write(picture, shots[0]); ctx.site.write(square, shots[1]);
	return { groups, passes: s.load.passes, picture, square, at: r.at };
}

const repoPath = (where, rel) => (where.folder ? where.folder + '/' : '') + rel;

// The shader's entry, as every list shows it; what hangs on its id (since, counts) is in versions.json.
function finish(a, where, s, sha, zip, drawn, commit, date, prev, ctx) {
	const zipUrl = `zips/${slug(s.id)}-${sha.slice(0, 8)}.zip`;
	ctx.site.write(zipUrl, zip);
	const licenceText = `licences/${s.licence.sha.slice(0, 12)}.txt`;
	ctx.site.write(licenceText, s.licence.text);
	ctx.versions.shaders[s.id] = {
		author: a.name, commit, checks: checks.CHECKS, sha256: sha, file: repoPath(where, s.rel),
		since: (prev && prev.since) || date, changed: prev && prev.sha256 === sha ? prev.changed : date,
		likes: prev ? prev.likes : 0, dislikes: prev ? prev.dislikes : 0, comments: prev ? prev.comments : 0, opens: prev ? prev.opens : 0, talk: prev ? prev.talk : null,
	};
	return {
		id: s.id, name: s.name, line: s.line, author: a.name, repository: a.address, commit,
		licence: s.licence.spdx, licenceText, groups: drawn.groups, passes: drawn.passes,
		picture: drawn.picture, square: drawn.square, zip: { url: zipUrl, bytes: zip.length, sha256: sha },
	};
}

module.exports = { buildAuthor, candidates, prepare, isWallpaper, slug, MOST_SHADERS };
