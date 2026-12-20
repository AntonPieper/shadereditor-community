'use strict';
// The page in a browser: a site served from its folder on this computer, and a tab that opens it. Time is
// the test's: frames are drawn only when tab.frame() says so, and only
// once the GPU is through with the one before, so that no frame is ever late.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Chrome } = require('../build/chrome');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8' };

/** Serve `dir` under /community/ (not at the top: every address is relative). Returns { url, asked, close }; `asked` is every path asked for.
 * `before(path)` may return a promise that the answer waits for. */
async function serve(dir, before) {
	const asked = [];
	const server = http.createServer(async (q, a) => {
		const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/community\//, '').replace(/^$/, 'index.html');
		asked.push(rel);
		if (before) await before(rel);
		const f = path.join(dir, rel);
		if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { a.writeHead(404).end(); return; }
		a.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(fs.readFileSync(f));
	});
	await new Promise(r => server.listen(0, '127.0.0.1', r));
	return { url: `http://127.0.0.1:${server.address().port}/community/`, asked, close: () => { server.closeAllConnections(); return new Promise(r => server.close(r)); } };
}

// In the page, before its own scripts.
const CLOCK = `(() => {
	let frames = [], id = 0, now = 1000;
	window.requestAnimationFrame = f => { frames.push([++id, f]); return id; };
	window.cancelAnimationFrame = i => { frames = frames.filter(x => x[0] !== i); };
	const gl = WebGL2RenderingContext.prototype, fence = gl.fenceSync;
	let drawn = null, ticks = 0;
	const state = gl.getSyncParameter, made = new WeakMap();
	gl.fenceSync = function (...a) { const sync = fence.apply(this, a); drawn = { gl: this, sync }; made.set(sync, ticks); return sync; };
	// test.slow(pixels) says how many frames of the screen the GPU takes for a picture of that size.
	gl.getSyncParameter = function (sync, what) { return test.slow && ticks - made.get(sync) < test.slow(this.drawingBufferWidth * this.drawingBufferHeight) ? gl.UNSIGNALED : state.call(this, sync, what); };
	const busy = () => drawn && !drawn.gl.isContextLost() && drawn.gl.isSync(drawn.sync) && state.call(drawn.gl, drawn.sync, 0x9114) !== 0x9119;   // SYNC_STATUS, SIGNALED
	const channel = new MessageChannel(); let woken = [];
	channel.port1.onmessage = () => woken.shift()();
	const task = () => new Promise(r => { woken.push(r); channel.port2.postMessage(0); });
	window.broken = [];
	addEventListener('securitypolicyviolation', e => broken.push(e.violatedDirective + ' ' + e.blockedURI));
	window.test = {
		async frame(ms) { do await task(); while (busy()); now += ms; ticks++; const f = frames; frames = []; for (const [, g] of f) g(now); return f.length; },
		// Resolves with what ask() returns once it is something: asked now, and again whenever the page changes.
		until(ask) { return new Promise(r => { let o; const look = () => { const v = ask(); if (v) { o.disconnect(); r(v); } }; o = new MutationObserver(look); o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); look(); }); },
	};
})()`;

const SHOWN = `test.until(() => document.querySelector('main h1') && !document.querySelector('main[aria-busy]')).then(() => true)`;

/**
 * A tab on `url`. Every wait ends when what it waits for cannot come any more: Chrome is gone, the page crashed, or a
 * script of the page threw.
 * `opts`: width, height, density, clock (false: real time), angle, before (a script that runs first), reduced (motion).
 */
async function open(url, opts = {}) {
	const { width = 412, height = 800, density = 1 } = opts;
	const live = await new Chrome({ hosts: ', EXCLUDE 127.0.0.1', angle: opts.angle }).launch();
	const tab = {
		call: live.call, evaluate: live.evaluate, close: live.kill,
		frame: ms => live.evaluate(`test.frame(${ms})`),
		until: ask => live.evaluate(`test.until(() => ${ask})`),
		text: s => live.evaluate(`(document.querySelector(${JSON.stringify(s)}) || {}).textContent`),
		texts: s => live.evaluate(`[...document.querySelectorAll(${JSON.stringify(s)})].map(e => e.textContent)`),
		/** A real press and release of the mouse on the middle of an element (a tap: what the page may run code after). */
		async tap(s) {
			const at = await live.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(s)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, hit = document.elementFromPoint(x, y); return hit && (e.contains(hit) || hit.contains(e)) && b.width ? [x, y] : null; })()`);
			if (!at) throw new Error(`nothing to tap: ${s} is not there, not shown, or covered`);
			const [x, y] = at;
			for (const type of ['mousePressed', 'mouseReleased']) await live.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
		},
		/** The view the address asks for is shown (the page marks the time in between as busy). */
		shown: () => live.evaluate(SHOWN),
		/** Follow an address within the page, as a link from elsewhere does, until its view is shown. */
		go: hash => live.evaluate(`new Promise(r => { addEventListener('hashchange', r, { once: true }); location.hash = ${JSON.stringify(hash)}; }).then(() => ${SHOWN})`),
		/** Run the shader that is shown: true when it runs, else the sentence that says why not. Frames are given to it while it tries its size. */
		async run() {
			await live.evaluate(`document.querySelector('.run').click()`);
			return tab.running();
		},
		async running() {
			const said = `(document.querySelector('.stage[data-state=running]') !== null || (document.querySelector('.about [role=status]') || {}).textContent)`;
			await tab.until(`document.querySelector('canvas') || ${said}`);
			for (;;) { const v = await live.evaluate(said); if (v) return v; await tab.frame(1000 / 60); }
		},
		async shot(file) { const r = await live.call('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.result.data, 'base64')); },
	};
	try {
		await live.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: density, mobile: width < 800 });
		await live.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: opts.reduced ? 'reduce' : 'no-preference' }] });
		await live.call('Page.enable');
		live.on('Runtime.exceptionThrown', p => live.fail('the page threw: ' + ((p.exceptionDetails.exception || {}).description || p.exceptionDetails.text)));
		await live.call('Runtime.enable');
		const source = (opts.clock === false ? CLOCK.replace(/window\.(request|cancel)AnimationFrame = .*\n/g, '\n') : CLOCK) + ';' + (opts.before || '');
		await live.call('Page.addScriptToEvaluateOnNewDocument', { source });
		await Chrome.open(live, url);
		return tab;
	} catch (e) { live.kill(); throw e; }
}

module.exports = { serve, open };
