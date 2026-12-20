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
	/** @param opts.timeout milliseconds one call may take before Chrome is killed; opts.renderer 'swiftshader' (default) or a flag of --use-angle */
	constructor(opts = {}) {
		this.bin = opts.bin || findChrome();
		this.timeout = opts.timeout || 60000;
		this.angle = opts.angle || 'swiftshader';
		this.live = null;
	}

	available() { return !!this.bin; }

	async start() {
		if (!this.bin) throw new Error('no Chrome found; set CHROME to its path');
		const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'community-chrome-'));
		const shell = /headless-shell/.test(this.bin);
		const args = [shell ? '--headless' : '--headless=new', '--remote-debugging-port=0', `--use-angle=${this.angle}`, '--use-gl=angle',
			'--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--hide-scrollbars', '--no-first-run',
			'--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update',
			'--host-resolver-rules=MAP * ~NOTFOUND', `--user-data-dir=${profile}`, 'file://' + path.join(__dirname, 'page.html')];
		// No secrets: Chrome gets a path and a temporary home, nothing else.
		const env = { PATH: process.env.PATH, HOME: profile, TMPDIR: os.tmpdir() };
		const child = cp.spawn(this.bin, args, { stdio: ['ignore', 'ignore', 'pipe'], env });
		const cleanup = () => { try { child.kill('SIGKILL'); } catch (e) { } try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch (e) { } };
		let buf = '';
		const url = await new Promise((res, rej) => {
			child.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) res(m[0]); });
			child.on('exit', () => rej(new Error('chrome exited: ' + buf.slice(-400))));
			setTimeout(() => rej(new Error('chrome did not start')), 30000).unref();
		}).catch(e => { cleanup(); throw e; });
		const port = new URL(url).port;
		const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
		const ws = new WebSocket(target.webSocketDebuggerUrl);
		await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
		let id = 0; const pending = new Map();
		ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
		const call = (method, params) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
		const evaluate = async (expr) => {
			const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
			if (r.error) throw new Error(r.error.message);
			if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
			return r.result.result.value;
		};
		const live = { evaluate, kill: () => { try { ws.close(); } catch (e) { } cleanup(); }, child };
		child.on('exit', () => { if (this.live === live) this.live = null; for (const p of pending.values()) p({ error: { message: 'chrome exited' } }); });
		for (let i = 0; i < 500 && (await evaluate('typeof window.api')) !== 'object'; i++) await new Promise(r => setTimeout(r, 20));
		this.live = live;
		return live;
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
