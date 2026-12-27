// The page in a browser: a site served from its folder on this computer, and a tab that opens it. Time is
// the test's: frames are drawn only when tab.frame() says so, and only
// once the GPU is through with the one before, so that no frame is ever late.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Browser, describeException } from '../build/devtools.ts';

const TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml',
	'.zip': 'application/zip',
	'.txt': 'text/plain; charset=utf-8',
};

/** What is done before a file is answered: the answer waits for it. `false`: the answer is a failure. */
export type Hold = (rel: string) => void | boolean | Promise<void | boolean>;

export interface Server {
	url: string;
	/** Every path asked for. */
	asked: string[];
	close(): Promise<void>;
}

/** Serve `dir` under /community/, as hosts do: a folder is its index.html, and what is not there is 404.html. */
export async function serve(dir: string, hold?: Hold): Promise<Server> {
	const asked: string[] = [];
	const server = http.createServer(async (request, response) => {
		const { pathname } = new URL(request.url ?? '/', 'http://site');
		const rel = decodeURIComponent(pathname).replace(/^\/community\//, '').replace(/(^|\/)$/, '$1index.html');
		asked.push(rel);
		if (await hold?.(rel) === false) {
			response.writeHead(503).end();
			return;
		}
		const file = path.join(dir, rel);
		if (!file.startsWith(dir) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
			const missing = path.join(dir, '404.html');
			response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end(fs.existsSync(missing) ? fs.readFileSync(missing) : '');
			return;
		}
		const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
		// What has its content's hash in its name is kept, as hosts let it be: a page whose style sheet is not there at once
		// may come without its transition.
		const keeping = rel.startsWith('_astro/') ? 'max-age=600' : 'no-store';
		response.writeHead(200, { 'content-type': type, 'cache-control': keeping }).end(fs.readFileSync(file));
	});
	await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}/community/`,
		asked,
		close() {
			server.closeAllConnections();
			return new Promise(resolve => server.close(() => resolve()));
		},
	};
}

/**
 * In the page, before its own scripts. `test.frame(ms)` draws one frame, `ms` after the last, and says how many
 * asked for it; `test.pending()` how many ask now. `test.beat()` lets every repeated timer come once, and says how many
 * are left. `test.revealed()`
 * resolves when the page has taken the place of the one before. `test.until(ask)` resolves with what ask() returns once it is something: asked now, and again
 * whenever the page changes. `test.slow(pixels)`, when a test sets it, says how many frames of the screen the GPU
 * takes for a picture of that size, and `test.build` how many it takes to build a program that is first drawn; what
 * is given to it meanwhile waits. A draw into no pixel builds and costs nothing more. `broken` has what the page's
 * own policy refused.
 */
const TEST = `(() => {
	let frames = [];
	let id = 0;
	let now = 1000;
	window.requestAnimationFrame = draw => {
		frames.push([++id, draw]);
		return id;
	};
	const timers = new Map();
	window.setInterval = look => {
		timers.set(++id, look);
		return id;
	};
	window.clearInterval = cleared => { timers.delete(cleared); };
	window.cancelAnimationFrame = cancelled => { frames = frames.filter(([other]) => other !== cancelled); };

	const gl = WebGL2RenderingContext.prototype;
	const { fenceSync, getSyncParameter, useProgram, scissor, enable, disable } = gl;
	const madeAt = new WeakMap();
	const built = new WeakSet();
	let ticks = 0;
	let builtAt = 0;
	let drawn = null;
	let used = null;
	// Whether the scissor test lets nothing through, and whether something was drawn since the last fence.
	let isCut = false;
	let isEmpty = false;
	let hasPixels = false;
	const takes = gl => test.slow ? test.slow(gl.drawingBufferWidth * gl.drawingBufferHeight) : 0;
	gl.useProgram = function (program) {
		used = program;
		useProgram.call(this, program);
	};
	gl.scissor = function (x, y, width, height) {
		isEmpty = !width || !height;
		scissor.call(this, x, y, width, height);
	};
	gl.enable = function (what) {
		isCut ||= what === gl.SCISSOR_TEST;
		enable.call(this, what);
	};
	gl.disable = function (what) {
		isCut &&= what !== gl.SCISSOR_TEST;
		disable.call(this, what);
	};
	for (const name of ['drawArrays', 'drawArraysInstanced', 'drawElements']) {
		const draw = gl[name];
		gl[name] = function (...args) {
			if (used && !built.has(used)) {
				built.add(used);
				builtAt = Math.max(builtAt, ticks) + (test.build ?? 0);
			}
			hasPixels ||= !(isCut && isEmpty);
			draw.apply(this, args);
		};
	}
	gl.fenceSync = function (...args) {
		const sync = fenceSync.apply(this, args);
		// Nothing is done before what was given earlier.
		if (drawn?.gl === this) {
			const before = madeAt.get(drawn.sync);
			hasPixels ||= before.hasPixels && ticks - before.at < takes(this);
		}
		drawn = { gl: this, sync };
		madeAt.set(sync, { at: Math.max(ticks, builtAt), hasPixels });
		hasPixels = false;
		return sync;
	};
	gl.getSyncParameter = function (sync, name) {
		const { at, hasPixels } = madeAt.get(sync);
		return ticks - at < (hasPixels ? takes(this) : 0) ? gl.UNSIGNALED : getSyncParameter.call(this, sync, name);
	};
	const isBusy = () => drawn && !drawn.gl.isContextLost() && drawn.gl.isSync(drawn.sync)
		&& getSyncParameter.call(drawn.gl, drawn.sync, gl.SYNC_STATUS) !== gl.SIGNALED;

	const channel = new MessageChannel();
	const woken = [];
	channel.port1.onmessage = () => woken.shift()();
	const task = () => new Promise(resolve => {
		woken.push(resolve);
		channel.port2.postMessage(0);
	});

	// While one page turns into another, a tap reaches neither.
	let revealed = Promise.withResolvers();
	addEventListener('pageswap', () => { revealed = Promise.withResolvers(); });
	addEventListener('pagereveal', ({ viewTransition }) => { revealed.resolve(viewTransition?.finished); });

	window.broken = [];
	addEventListener('securitypolicyviolation', event => broken.push(event.violatedDirective + ' ' + event.blockedURI));
	window.test = {
		async frame(ms) {
			do await task(); while (isBusy());
			now += ms;
			ticks++;
			const due = frames;
			frames = [];
			for (const [, draw] of due) draw(now);
			return due.length;
		},
		async beat() {
			do await task(); while (isBusy());
			for (const look of [...timers.values()]) look();
			return timers.size;
		},
		pending: () => frames.length,
		revealed: () => revealed.promise,
		until(ask) {
			return new Promise(resolve => {
				const observer = new MutationObserver(look);
				function look() {
					const answer = ask();
					if (!answer) return;
					observer.disconnect();
					resolve(answer);
				}
				observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
				look();
			});
		},
	};
})();`;

/** In the page: `given` has every value a uniform got, as [name, numbers], in order. */
export const KEEP_UNIFORMS = `window.given = [];
{
	const gl = WebGL2RenderingContext.prototype;
	const names = new WeakMap();
	const { getUniformLocation } = gl;
	gl.getUniformLocation = function (program, name) {
		const location = getUniformLocation.call(this, program, name);
		if (location) names.set(location, name);
		return location;
	};
	for (const setter of ['uniform1f', 'uniform1i', 'uniform1iv', 'uniform2fv', 'uniform3fv', 'uniform4fv', 'uniformMatrix2fv', 'uniformMatrix3fv']) {
		const set = gl[setter];
		gl[setter] = function (location, ...args) {
			// One number, or an array, where its values begin and how many there are.
			const [values, from, count] = args.slice(-3);
			given.push([names.get(location), args.length === 1 ? args : [...values.subarray(from, from + count)]]);
			set.call(this, location, ...args);
		};
	}
}`;

const SHOWN = `test.until(() => document.querySelector('main h1') && !document.querySelector('main[aria-busy]')).then(test.revealed).then(() => true)`;

export interface TabOptions {
	width?: number;
	height?: number;
	/** The person wants no motion. */
	reduced?: boolean;
	/** A script that runs before those of the page. */
	before?: string;
	/** The browser is set to dark. */
	dark?: boolean;
	/** More command line flags of Chrome. */
	flags?: string[];
	/** The screen is turned this many degrees, counter-clockwise. */
	angle?: number;
}

/**
 * A tab on an address. Every wait ends when what it waits for cannot come any more: Chrome is gone, the page
 * crashed, or a script of the page threw.
 */
export class Tab {
	private readonly browser: Browser;
	/** The top of the site. */
	private readonly top: string;

	private constructor(browser: Browser, top: string) {
		this.browser = browser;
		this.top = top;
	}

	/** A tab on an address of the site whose top is `top`. */
	static async open(top: string, at: string, { width = 412, height = 800, reduced = false, before = '', dark = false, flags = [], angle = 0 }: TabOptions = {}): Promise<Tab> {
		const browser = await Browser.launch({ hosts: ', EXCLUDE 127.0.0.1', flags });
		try {
			await browser.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 800, screenOrientation: { type: angle % 180 ? 'landscapePrimary' : 'portraitPrimary', angle } });
			await browser.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }, { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
			browser.on<{ exceptionDetails: Parameters<typeof describeException>[0] }>('Runtime.exceptionThrown', event => browser.fail(`the page threw: ${describeException(event.exceptionDetails)}`));
			await browser.call('Browser.grantPermissions', { permissions: ['sensors'] });
			await browser.call('Runtime.enable');
			await browser.call('Page.enable');
			await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: TEST + before });
			await browser.open(top + at);
			return new Tab(browser, top);
		} catch (thrown) {
			browser.kill();
			throw thrown;
		}
	}

	close(): void {
		this.browser.kill();
	}

	/** A call of the DevTools protocol. */
	call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
		return this.browser.call(method, params);
	}

	evaluate<Value = unknown>(expression: string): Promise<Value> {
		return this.browser.evaluate<Value>(expression);
	}

	/** Draw one frame, `ms` after the last; how many asked for it. */
	frame(ms: number): Promise<number> {
		return this.evaluate(`test.frame(${ms})`);
	}

	/** Wait until an expression is something. */
	until(expression: string): Promise<unknown> {
		return this.evaluate(`test.until(() => ${expression})`);
	}

	/** The text of the first element a selector finds. */
	async text(selector: string): Promise<string> {
		const text = await this.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
		if (text === null) throw new Error(`${selector} is not there`);
		return text;
	}

	texts(selector: string): Promise<string[]> {
		return this.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(element => element.textContent)`);
	}

	/** A real press and release of the mouse on the middle of an element (a tap: what the page may run code after). */
	async tap(selector: string): Promise<void> {
		const middle = await this.evaluate<[number, number] | null>(`(() => {
			const element = document.querySelector(${JSON.stringify(selector)});
			if (!element) return null;
			element.scrollIntoView({ block: 'center' });
			const box = element.getBoundingClientRect();
			const x = box.x + box.width / 2;
			const y = box.y + box.height / 2;
			const hit = document.elementFromPoint(x, y);
			return hit && box.width && (element.contains(hit) || hit.contains(element)) ? [x, y] : null;
		})()`);
		if (!middle) throw new Error(`nothing to tap: ${selector} is not there, not shown, or covered`);
		const [x, y] = middle;
		await this.mouse('mousePressed', x, y);
		await this.mouse('mouseReleased', x, y);
	}

	/** One event of the left button at a point of the window. */
	async mouse(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number): Promise<void> {
		await this.browser.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
	}

	/** The page is shown, and what it searches for (it marks the time in between as busy). */
	async shown(): Promise<void> {
		await this.evaluate(SHOWN);
	}

	/** Open an address of the site, as a link from elsewhere does. */
	async go(at: string): Promise<void> {
		await this.browser.open(this.top + at);
		await this.shown();
	}

	/** Wait until the page at an address of the site has loaded, or is back from where Chrome keeps pages for the way back. */
	async arrive(at: string): Promise<void> {
		const isThere = `location.href === ${JSON.stringify(this.top + at)} && document.readyState === 'complete'`;
		for (;;) {
			// Listen first, then ask. A page that is just left may never answer: the next one ends the question.
			const another = Promise.race([this.browser.next('Page.loadEventFired'), this.browser.next('Page.frameNavigated')]);
			another.catch(() => { /* heard below, or not waited for */ });
			if (await Promise.race([this.evaluate<boolean>(isThere).catch(() => false), another.then(() => false)])) break;
			await another;
		}
		await this.shown();
	}

	/** Type into the search, all at once, until what it finds is shown. */
	async search(words: string): Promise<void> {
		await this.type(words);
		await this.shown();
	}

	async type(words: string): Promise<void> {
		await this.evaluate(`(() => {
			const input = document.querySelector('input');
			input.value = ${JSON.stringify(words)};
			input.dispatchEvent(new Event('input', { bubbles: true }));
		})()`);
	}

	/** Press Run: true when the shader runs, else the sentence that says why not. */
	async run(): Promise<true | string> {
		await this.evaluate(`document.querySelector('.run').click()`);
		return this.running();
	}

	/** Whether the shader that was started runs, or why not. Frames are given to it while it tries its size. */
	async running(): Promise<true | string> {
		// A sentence says why not only when the run is over: a shader that runs may have one too ("It cannot hear").
		const said = `(document.querySelector('.stage[data-state=running]') !== null || document.querySelector('.stage[data-state=still]') && document.querySelector('.about [role=status]').textContent)`;
		await this.until(`document.querySelector('canvas') || ${said}`);
		for (;;) {
			const answer = await this.evaluate<true | string>(said);
			if (answer) return answer;
			await this.frame(1000 / 60);
		}
	}
}
