'use strict';
// The gallery: reads the site's JSON (FORMAT.md, version 1) and shows it. What strangers wrote (names,
// sentences, authors) only ever becomes text. The address of the page says what it shows:
//   #                    the picks
//   #list:touch:2        page 2 of a list; a key of lists/
//   #search:ink          what a search finds
//   #anna/Rain           one shader, by its id (no author's name has a colon)
(() => {
	const LISTS = [   // in the order shown; each only when it holds something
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
	const ON_THE_PHONE = {   // what a browser has not
		tilt: 'follows how you tilt and turn it',
		sound: 'listens through the microphone',
		camera: 'looks through the camera',
		phone: 'reads the phone itself, such as its battery or its light sensor',
	};
	const HERE = { tilt: 'as if held still', sound: 'in silence', camera: 'with a drawn face in place of the camera', phone: 'with fixed values' };
	const ENDED = {
		none: 'This browser cannot run it: it has no WebGL 2. The picture shows how it looks.',
		compile: 'It does not run on this device: its graphics driver refuses the code. The picture shows how it looks.',
		lost: 'It stopped because the graphics driver gave up on it. The picture shows how it looks.',
		heavy: 'It is too heavy for this device and was stopped. The picture shows how it looks.',
		file: 'It could not be loaded. Check your connection, then run it again.',
	};

	const $ = s => document.querySelector(s);
	const main = $('main'), nav = $('nav'), form = $('form'), input = $('input');
	const still = matchMedia('(prefers-reduced-motion: reduce)');

	/** An element with properties and children; a string is text, never HTML. */
	function el(tag, props, ...children) {
		const e = document.createElement(tag);
		for (const [k, v] of Object.entries(props || {})) if (k in e) e[k] = v; else e.setAttribute(k, v);
		e.append(...children.filter(c => c !== null && c !== undefined && c !== ''));
		return e;
	}
	/** A link out of the site if `url` is https, else its text alone. */
	function outside(url, text) {
		let ok = false;
		try { ok = new URL(url).protocol === 'https:'; } catch (e) { }
		return ok ? el('a', { href: url, rel: 'noopener' }, text) : document.createTextNode(text);
	}
	/** The address of a file of this site; null for anything that leads elsewhere. */
	function inside(rel) {
		try { const u = new URL(rel, location.href); return typeof rel === 'string' && u.origin === location.origin && u.protocol === location.protocol ? u.href : null; } catch (e) { return null; }
	}

	// ---------------------------------------------------------------- data
	const files = new Map();
	/** The JSON of a file, read once; null when there is no such file. Anything else that fails throws, and is asked again next time. */
	function json(rel) {
		if (!files.has(rel)) {
			const p = fetch(rel).then(r => { if (r.ok) return r.json(); if (r.status === 404) return null; throw new Error(`${rel}: ${r.status}`); });
			files.set(rel, p);
			p.catch(() => files.delete(rel));
		}
		return files.get(rel);
	}
	const known = new Map();   // id -> entry, from every page read
	const keep = entries => { for (const e of entries) known.set(e.id, e); return entries; };

	/** The entry of `id`: from what was read, else from its author's list. null when it is gone. */
	async function entryOf(id) {
		const author = id.split('/')[0];
		if (!/^[A-Za-z0-9-]+$/.test(author)) return null;
		for (let n = 1, pages = 1; !known.has(id) && n <= pages; n++) {
			const list = await json(`lists/by-${author}-${n}.json`);
			if (!list) break;
			pages = list.pages; keep(list.shaders);
		}
		return known.get(id) || null;
	}

	const idHash = id => '#' + id.split('/').map(encodeURIComponent).join('/');
	const listHash = (key, page) => key === 'picks' ? '#' : `#list:${key}${page > 1 ? ':' + page : ''}`;

	/** What the address asks for. */
	function route() {
		let h;
		try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) { h = location.hash.slice(1); }
		if (!h) return { view: 'picks' };
		let m = /^list:(by-)?([A-Za-z0-9-]+)(?::([1-9]\d{0,5}))?$/.exec(h);
		if (m && (m[1] || LISTS.some(l => l[0] === m[2]))) return { view: 'list', key: (m[1] || '') + m[2], author: m[1] ? m[2] : null, page: Number(m[3] || 1) };
		m = /^search:(.*)$/s.exec(h);
		if (m) return { view: 'search', words: m[1] };
		return { view: 'shader', id: h };
	}

	// ---------------------------------------------------------------- pieces
	const picture = (src, width, height, lazy) => el('img', { ...(lazy ? { loading: 'lazy' } : {}), decoding: 'async', alt: '', width, height, src: inside(src) || '' });

	function entry(e, lazy) {
		const by = [e.author, e.likes > 0 && `${e.likes} ${e.likes === 1 ? 'like' : 'likes'}`, e.comments > 0 && `${e.comments} ${e.comments === 1 ? 'comment' : 'comments'}`];
		return el('li', { className: 'entry' },
			el('a', { href: idHash(e.id) }, picture(e.picture, 270, 600, lazy), el('span', null, e.name)),
			e.line ? el('p', null, e.line) : null,
			el('p', { className: 'by' }, by.filter(Boolean).join(', ')));
	}
	const grid = (entries, lazy) => el('ul', { className: 'grid' }, ...entries.map(e => entry(e, lazy)));

	function pager(page, pages, hash) {
		if (pages < 2) return null;
		return el('nav', { className: 'pages', 'aria-label': 'Pages' },
			page > 1 ? el('a', { href: hash(page - 1), rel: 'prev' }, 'Previous') : null,
			el('span', null, `Page ${page} of ${pages}`),
			page < pages ? el('a', { href: hash(page + 1), rel: 'next' }, 'Next') : null);
	}
	const heading = text => el('h1', { tabIndex: -1 }, text);
	const message = (title, text, ...more) => ({ title, nodes: [heading(title), el('div', { className: 'message' }, el('p', null, text), ...more)] });

	// ---------------------------------------------------------------- views: each gives { title, nodes }
	function picks(index) {
		return { title: '', nodes: [
			heading('Pictures that move, drawn by code'),
			el('p', null, 'Each is a shader, a small program. Tap one to run it; the Android app ShaderEditor puts it on your home screen.'),
			el('div', { className: 'picks' }, ...index.picks.map((p, i) => el('section', null, el('h2', null, p.heading), grid(keep(p.shaders), i > 0)))),
		] };
	}

	async function list(r) {
		const data = await json(`lists/${r.key}-${r.page}.json`);
		if (!data) return message('Nothing here', r.page > 1 ? 'This list has fewer pages now.' : 'This list holds nothing now.', el('p', null, el('a', { href: r.page > 1 ? listHash(r.key) : '#' }, r.page > 1 ? 'Its first page' : 'Back to the picks')));
		const [, name, line] = LISTS.find(l => l[0] === r.key) || [null, `Shaders by ${r.author}`, ''];
		return { title: name, nodes: [heading(name), line ? el('p', null, line) : null, el('section', null, grid(keep(data.shaders), true)), pager(r.page, data.pages, n => listHash(r.key, n))] };
	}

	const FOUND = 50;
	const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
	let shelf = null;   // search.json, made ready: [plain name, plain everything, row]
	let shown = 1;      // how many times FOUND results are shown
	async function search(r) {
		if (!shelf) {
			const data = await json('search.json');
			const at = Object.fromEntries(data.fields.map((f, i) => [f, i]));
			shelf = data.shaders.map(s => { const row = { id: s[at.id], name: s[at.name], line: s[at.line], author: s[at.author], square: s[at.square] }; return [plain(row.name), plain(`${row.name} ${row.line} ${row.author}`), row]; });
		}
		const words = plain(r.words).split(/\s+/).filter(Boolean), q = r.words.trim();
		if (!words.length) return { title: 'Search', nodes: [heading('Search'), el('p', null, 'Type a name, an author, or what a shader shows.')] };
		const hits = shelf.filter(s => words.every(w => s[1].includes(w)));
		const rank = s => s[0].startsWith(words[0]) ? 0 : words.every(w => s[0].includes(w)) ? 1 : 2;
		hits.sort((a, b) => rank(a) - rank(b));
		const title = `Search: ${q}`;
		if (!hits.length) return { title, nodes: [heading(`Nothing found for “${q}”`), el('p', { role: 'status' }, 'Try one word, or part of one. The lists above sort shaders by what they answer to.')] };
		const rows = hits.slice(0, FOUND * shown).map(([, , e]) => el('li', { className: 'entry' },
			el('a', { href: idHash(e.id) }, picture(e.square, 144, 144, true), el('span', null, e.name)),
			e.line ? el('p', null, e.line) : null, el('p', { className: 'by' }, e.author)));
		const more = hits.length > rows.length ? el('button', { type: 'button', onclick: () => { shown++; show(false); } }, 'Show more') : null;
		return { title, nodes: [heading(`“${q}”`), el('p', { role: 'status' }, `${hits.length} ${hits.length === 1 ? 'shader' : 'shaders'}`), el('ul', { className: 'found' }, ...rows), more && el('div', { className: 'message' }, more)] };
	}

	const bytes = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
	const join = parts => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

	async function shader(r, tapped) {
		const e = await entryOf(r.id);
		if (!e) {
			const moved = await json('moved-ids.json'), to = moved && Object.hasOwn(moved.moved, r.id) ? moved.moved[r.id] : null;
			if (to && to !== r.id) { location.replace(idHash(to)); return null; }   // the change of address shows it
			return message('This shader is gone', 'Its author removed it or gave it another name.', el('p', null, el('a', { href: '#' }, 'See the picks')));
		}
		const groups = Object.keys(ON_THE_PHONE).filter(g => e.groups.includes(g)), touch = e.groups.includes('touch');
		const status = el('p', { role: 'status' });
		const run = el('button', { type: 'button', className: 'run', 'aria-label': `Run ${e.name}` }, 'Run');
		const stop = el('button', { type: 'button', hidden: true }, 'Stop');
		const stage = el('div', { className: 'stage' }, picture(e.picture, 270, 600, false), run);
		stage.dataset.state = 'still';
		if (touch) stage.dataset.touch = '';
		const ended = why => { stop.hidden = true; status.textContent = ENDED[why]; };
		const start = async () => {
			status.textContent = '';
			stage.dataset.state = 'starting';
			let job;
			try { [job] = await Promise.all([json(inside(e.run)), runtime()]); } catch (x) { job = null; }
			if (!stage.isConnected || stage.dataset.state !== 'starting') return;   // left or stopped meanwhile
			if (!job || job.version !== 1) { stage.dataset.state = 'still'; ended('file'); return; }
			stop.hidden = false;
			if (document.activeElement === run) stop.focus();
			Player.start(stage, job, touch, ended);
		};
		run.onclick = start;
		stop.onclick = () => { Player.stop(); stop.hidden = true; run.focus(); };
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

	const halt = () => { if (typeof Player !== 'undefined') Player.stop(); };   // not there until a first shader ran
	let code = null;
	/** The runtime and the player, loaded when the first shader is run. */
	function runtime() {
		const load = src => new Promise((ok, no) => { const s = el('script', { src, onload: ok }); s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.append(s); });
		code = code || load('runtime.js').then(() => load('player.js'));
		code.catch(() => { code = null; });
		return code;
	}

	// ---------------------------------------------------------------- from one view to the next
	const scrolled = new Map();   // address -> how far down it was left
	let tap = null;               // the entry whose link was followed, until its view is shown
	let followed = false;         // the address changed by a link of this page, not by back or forward
	let now = null, last = null;  // what is shown: { view, hash, name }, and the list before it
	let turn = 0;
	history.scrollRestoration = 'manual';

	function names() {
		const r = route();
		for (const a of nav.children) {
			if (a.hash === location.hash || (r.view === 'list' && a.getAttribute('href') === listHash(r.key))) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
			else a.removeAttribute('aria-current');
		}
	}

	/** Show what the address says. `moved`: it is another address than before. */
	async function show(moved) {
		const mine = ++turn, r = route(), hash = location.hash || '#', tapped = tap, byLink = followed;
		tap = null; followed = false;
		let view;
		if (moved) halt();
		if (moved && now) scrolled.set(now.hash, scrollY);
		if (moved && now && now.view !== 'shader') last = { ...now, direct: byLink };
		else if (moved && last) last.direct = false;
		main.setAttribute('aria-busy', 'true');
		try {
			const index = await json('index.json');
			if (!index) throw new Error('no index.json');
			if (index.version !== 1) view = message('This page is too old', `The list is written in a newer form (${String(index.version)}) than this page reads. Reload the page.`);
			else {
				if (!nav.firstChild) {
					nav.append(el('a', { href: '#' }, 'Picks'), ...LISTS.filter(([k]) => k === 'new' ? index.shaders > 0 : index.groups[k] > 0).map(([k, name]) => el('a', { href: listHash(k) }, name)));
					form.hidden = false;
					if (index.moved) $('footer p').append(' ', outside(index.moved, 'This gallery has moved.'));
				}
				view = r.view === 'picks' ? picks(index) : r.view === 'list' ? await list(r) : r.view === 'search' ? await search(r) : await shader(r, tapped);
			}
		} catch (e) {
			view = message('This did not load', 'Check your connection, then try again.', el('button', { type: 'button', onclick: () => show(false) }, 'Try again'));
		}
		if (mine !== turn || !view) return;   // another address was asked for meanwhile

		const put = () => {
			halt();   // again: Run may have been pressed in the old view while this one was loading
			main.replaceChildren(...view.nodes.filter(Boolean));
			main.removeAttribute('aria-busy');
			document.body.dataset.view = r.view;
			document.title = view.title ? `${view.title} · Community shaders` : 'Community shaders';
			if (r.view !== 'search') input.value = ''; else if (document.activeElement !== input) input.value = r.words;
			names();
			if (!moved) return;
			const opened = now && !byLink ? [...main.querySelectorAll('.entry a')].find(a => a.getAttribute('href') === now.hash) : null;
			if (document.activeElement !== input && now) (opened || $('h1')).focus({ preventScroll: true });
			scrollTo(0, byLink || !now ? 0 : scrolled.get(hash) || 0);
		};
		const image = tapped && tapped.querySelector('img');
		if (view.hero && image && image.isConnected && document.startViewTransition && !still.matches) {
			// The picture that was tapped becomes the stage.
			image.style.viewTransitionName = 'shader';
			const t = document.startViewTransition(() => { image.style.viewTransitionName = ''; put(); view.hero.style.viewTransitionName = 'shader'; });
			t.finished.finally(() => { view.hero.style.viewTransitionName = ''; });
			await t.updateCallbackDone;
		} else put();
		const name = r.view === 'picks' ? 'Picks' : r.view === 'search' ? 'the search' : view.title;
		now = { view: r.view, hash, name };
		if (view.shown && mine === turn) view.shown();
	}

	document.addEventListener('click', e => {
		const a = e.target.closest('a[href^="#"]');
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
})();
