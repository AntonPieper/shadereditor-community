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

/** Serve `dir` under /community/ (not at the top: every address is relative). */
export async function serve(dir: string, hold?: Hold): Promise<Server> {
	const asked: string[] = [];
	const server = http.createServer(async (request, response) => {
		const { pathname } = new URL(request.url ?? '/', 'http://site');
		const rel = decodeURIComponent(pathname).replace(/^\/community\//, '') || 'index.html';
		asked.push(rel);
		if (await hold?.(rel) === false) {
			response.writeHead(503).end();
			return;
		}
		const file = path.join(dir, rel);
		if (!file.startsWith(dir) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
			response.writeHead(404).end();
			return;
		}
		const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
		response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(fs.readFileSync(file));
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
 * asked for it. `test.until(ask)` resolves with what ask() returns once it is something: asked now, and again
 * whenever the page changes. `test.slow(pixels)`, when a test sets it, says how many frames of the screen the GPU
 * takes for a picture of that size. `broken` has what the page's own policy refused.
 */
const TEST = `(() => {
	let frames = [];
	let id = 0;
	let now = 1000;
	window.requestAnimationFrame = draw => {
		frames.push([++id, draw]);
		return id;
	};
	window.cancelAnimationFrame = cancelled => { frames = frames.filter(([other]) => other !== cancelled); };

	const gl = WebGL2RenderingContext.prototype;
	const { fenceSync, getSyncParameter } = gl;
	const madeAt = new WeakMap();
	let ticks = 0;
	let drawn = null;
	gl.fenceSync = function (...args) {
		const sync = fenceSync.apply(this, args);
		drawn = { gl: this, sync };
		madeAt.set(sync, ticks);
		return sync;
	};
	gl.getSyncParameter = function (sync, name) {
		const takes = test.slow ? test.slow(this.drawingBufferWidth * this.drawingBufferHeight) : 0;
		return ticks - madeAt.get(sync) < takes ? gl.UNSIGNALED : getSyncParameter.call(this, sync, name);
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

const SHOWN = `test.until(() => document.querySelector('main h1') && !document.querySelector('main[aria-busy]')).then(() => true)`;

export interface TabOptions {
	width?: number;
	height?: number;
	/** The person wants no motion. */
	reduced?: boolean;
	/** A script that runs before those of the page. */
	before?: string;
}

/**
 * A tab on an address. Every wait ends when what it waits for cannot come any more: Chrome is gone, the page
 * crashed, or a script of the page threw.
 */
export class Tab {
	private readonly browser: Browser;

	private constructor(browser: Browser) {
		this.browser = browser;
	}

	static async open(url: string, { width = 412, height = 800, reduced = false, before = '' }: TabOptions = {}): Promise<Tab> {
		const browser = await Browser.launch({ hosts: ', EXCLUDE 127.0.0.1' });
		try {
			await browser.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 800 });
			await browser.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
			browser.on<{ exceptionDetails: Parameters<typeof describeException>[0] }>('Runtime.exceptionThrown', event => browser.fail(`the page threw: ${describeException(event.exceptionDetails)}`));
			await browser.call('Runtime.enable');
			await browser.call('Page.enable');
			await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: TEST + before });
			await browser.open(url);
			return new Tab(browser);
		} catch (thrown) {
			browser.kill();
			throw thrown;
		}
	}

	close(): void {
		this.browser.kill();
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

	/** The view the address asks for is shown (the page marks the time in between as busy). */
	async shown(): Promise<void> {
		await this.evaluate(SHOWN);
	}

	/** Follow an address within the page, as a link from elsewhere does, until its view is shown. */
	async go(hash: string): Promise<void> {
		await this.evaluate(`new Promise(resolve => {
			addEventListener('hashchange', resolve, { once: true });
			location.hash = ${JSON.stringify(hash)};
		}).then(() => ${SHOWN})`);
	}

	/** Press Run: true when the shader runs, else the sentence that says why not. */
	async run(): Promise<true | string> {
		await this.evaluate(`document.querySelector('.run').click()`);
		return this.running();
	}

	/** Whether the shader that was started runs, or why not. Frames are given to it while it tries its size. */
	async running(): Promise<true | string> {
		const said = `(document.querySelector('.stage[data-state=running]') !== null || document.querySelector('.about [role=status]')?.textContent)`;
		await this.until(`document.querySelector('canvas') || ${said}`);
		for (;;) {
			const answer = await this.evaluate<true | string>(said);
			if (answer) return answer;
			await this.frame(1000 / 60);
		}
	}
}
