'use strict';
// Chrome as a drawing machine: headless, WebGL 2 through ANGLE and SwiftShader (software, as on a
// runner without a GPU), no network, an empty profile and an environment without secrets. The page
// (page.html) is the only thing it loads; the only code of an author that runs is GLSL, in the browser.
// Node 22's own WebSocket and fetch are all it takes to drive it: no package.
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The Chrome to use: $CHROME, or a Chrome, Chromium or headless shell found on this computer; null if none. */
function findChrome() {
	if (process.env.CHROME) return process.env.CHROME;
	const home = os.homedir(), found = [];
	const playwright = path.join(home, 'Library/Caches/ms-playwright');
	if (fs.existsSync(playwright)) {
		for (const d of fs.readdirSync(playwright).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse()) {
			found.push(path.join(playwright, d, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'));
			found.push(path.join(playwright, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
		}
	}
	found.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
	for (const dir of (process.env.PATH || '').split(path.delimiter)) {
		for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome-headless-shell']) found.push(path.join(dir, n));
	}
	return found.find(f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } }) || null;
}

class Timeout extends Error { }

class Chrome {
	/**
	 * @param opts.timeout milliseconds one call may take before Chrome is killed; opts.angle 'swiftshader' (default) or
	 * another value of --use-angle; opts.hosts what --host-resolver-rules excludes (nothing: no network at all)
	 */
	constructor(opts = {}) {
		this.bin = opts.bin || findChrome();
		this.timeout = opts.timeout || 60000;
		this.angle = opts.angle || 'swiftshader';
		this.hosts = opts.hosts || '';
		this.live = null;
	}

	available() { return !!this.bin; }

	/** Chrome on a blank page: { call(method, params), next(event), on(event, f), fail(message), evaluate(expression), kill, child } of its DevTools protocol. */
	async launch() {
		if (!this.bin) throw new Error('no Chrome found; set CHROME to its path');
		const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'community-chrome-'));
		const shell = /headless-shell/.test(this.bin);
		// Chrome starts on a blank page; the page itself is navigated to once we listen for its load event.
		const args = [shell ? '--headless' : '--headless=new', '--remote-debugging-port=0', `--use-angle=${this.angle}`, '--use-gl=angle',
			'--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--hide-scrollbars', '--no-first-run',
			'--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update',
			`--host-resolver-rules=MAP * ~NOTFOUND${this.hosts}`, `--user-data-dir=${profile}`, 'about:blank'];
		// No secrets: Chrome gets a path and a temporary home, nothing else.
		const env = { PATH: process.env.PATH, HOME: profile, TMPDIR: os.tmpdir() };
		const child = cp.spawn(this.bin, args, { stdio: ['ignore', 'ignore', 'pipe'], env });
		const cleanup = () => { try { child.kill('SIGKILL'); } catch (e) { } try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch (e) { } };
		let buf = '';
		const pending = new Map(), waiting = new Map();   // answers to calls, by id; the next event of a kind, by method
		let ws;
		const kill = () => { try { if (ws) ws.close(); } catch (e) { } cleanup(); };
		try {
			const url = await new Promise((res, rej) => {
				child.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) res(m[0]); });
				child.on('exit', () => rej(new Error('chrome exited: ' + buf.slice(-400))));
				setTimeout(() => rej(new Error('chrome did not start')), 30000).unref();   // a limit, not a wait
			});
			const port = new URL(url).port;
			const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
			ws = new WebSocket(target.webSocketDebuggerUrl);
			await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
			let id = 0;
			ws.onmessage = e => {
				const m = JSON.parse(e.data);
				if (m.method === 'Inspector.targetCrashed') fail('the page crashed');
				if (heard.has(m.method)) heard.get(m.method)(m.params);
				if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
				else if (m.method && waiting.has(m.method)) { waiting.get(m.method)(m); waiting.delete(m.method); }
			};
			// Whoever waits hears when what it waits for can no longer come: the first such event answers everything, now and later.
			let failed = null;
			const heard = new Map();
			const fail = message => { failed = failed || { error: { message } }; for (const p of [...pending.values(), ...waiting.values()]) p(failed); pending.clear(); waiting.clear(); };
			child.on('exit', () => fail('chrome exited'));
			ws.onclose = () => fail('the connection to chrome closed');
			const call = (method, params) => new Promise(res => { if (failed) { res(failed); return; } const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
			const next = method => new Promise(res => { if (failed) res(failed); else waiting.set(method, res); });
			const on = (method, f) => heard.set(method, f);
			await call('Inspector.enable');
			const evaluate = async (expr) => {
				const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
				if (r.error) throw new Error(r.error.message);
				if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
				return r.result.result.value;
			};
			return { call, next, on, fail, evaluate, kill, child };
		} catch (e) { kill(); throw e; }
	}

	/** Open an address; it is loaded when Chrome says so: listen first, then navigate. */
	static async open(live, url) {
		await live.call('Page.enable');
		const loaded = live.next('Page.loadEventFired');
		const nav = await live.call('Page.navigate', { url });
		if (nav.error || nav.result.errorText) throw new Error('the page cannot be opened: ' + (nav.error ? nav.error.message : nav.result.errorText));
		const l = await Promise.race([loaded, new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not load')), 30000).unref())]);   // a limit, not a wait
		if (l.error) throw new Error(l.error.message);
	}

	/** Chrome on the build's own page, ready for call(). */
	async start() {
		const live = await this.launch();
		try {
			await Chrome.open(live, 'file://' + path.join(__dirname, 'page.html'));
			if ((await live.evaluate('typeof window.api')) !== 'object') throw new Error('the page has loaded but offers no api');
			live.child.on('exit', () => { if (this.live === live) this.live = null; });
			this.live = live;
			return live;
		} catch (e) { live.kill(); throw e; }
	}

	/**
	 * window.api[name](arg) in the page. If it takes longer than the timeout Chrome is killed
	 * (a shader that never ends is the one thing the page cannot stop itself) and Timeout is thrown;
	 * the next call starts a new Chrome.
	 */
	async call(name, arg) {
		const live = this.live || await this.start();
		let timer;
		const limit = new Promise((_, rej) => { timer = setTimeout(() => { live.kill(); this.live = null; rej(new Timeout(`did not finish within ${this.timeout / 1000} s`)); }, this.timeout); });
		try { return await Promise.race([live.evaluate(`window.api.${name}(${JSON.stringify(arg)})`), limit]); }
		catch (e) {
			if (!(e instanceof Timeout)) { live.kill(); this.live = null; }   // a page that fails is not trusted for the next shader
			throw e;
		} finally { clearTimeout(timer); }
	}

	close() { if (this.live) { this.live.kill(); this.live = null; } }
}

module.exports = { Chrome, Timeout, findChrome };
