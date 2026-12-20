'use strict';
// picks.md: headings ("## Calm") and the shaders under them as links, written by hand. A link's
// address may be the id of a shader ("anton/Ink"), or the address of its file or folder at its
// author's host, below the address the author's line in authors.md gives.

/** [{ heading, links: [{ text, target }] }] of a picks.md; text before the first heading is for people. */
function parsePicks(text) {
	const out = [];
	for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
		const h = /^##\s+(.*?)\s*#*\s*$/.exec(line);
		if (h && line.startsWith('## ')) { out.push({ heading: h[1], links: [] }); continue; }
		const m = /^\s*[-*+]\s+\[([^\]]*)\]\(\s*([^)\s]*)\s*\)/.exec(line);
		if (m && out.length) out[out.length - 1].links.push({ text: m[1], target: m[2] });
	}
	return out;
}

const bare = p => p.replace(/\/+$/, '').replace(/\/main\.frag$/i, '').replace(/\.frag$/i, '');
const browse = a => a.replace(/\/-\/blob\//, '/-/tree/').replace(/\/blob\//, '/tree/').replace(/\/src\/branch\//, '/src/branch/').replace(/\/+$/, '');

/** The id a pick's link names, or null. `authors`: [{ name, address }]. */
function pickId(target, authors) {
	let t;
	try { t = decodeURIComponent(target); } catch (e) { return null; }
	if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) {
		const [name, ...rest] = t.split('/');
		return authors.some(a => a.name === name) && rest.length ? `${name}/${bare(rest.join('/'))}` : null;
	}
	const there = browse(t);
	for (const a of authors) {
		const base = browse(decodeURIComponent(a.address));
		if (there.startsWith(base + '/')) return `${a.name}/${bare(there.slice(base.length + 1))}`;
	}
	return null;
}

/** [{ heading, ids }] for the shaders that exist; `notes` gets a sentence for each link that leads nowhere. */
function resolvePicks(text, authors, exists, notes) {
	return parsePicks(text).map(p => ({
		heading: p.heading,
		ids: p.links.flatMap(l => {
			const id = pickId(l.target, authors);
			if (id && exists(id)) return [id];
			notes.push(`picks.md: "${l.text}" under "${p.heading}" leads to no listed shader`);
			return [];
		}),
	}));
}

module.exports = { parsePicks, pickId, resolvePicks };
