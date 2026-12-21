// Chrome as a drawing machine, on the build's own page (page.html): the only thing it loads. The only code of
// an author that runs is GLSL, in the browser.
import fs from 'node:fs';
import path from 'node:path';
import { compiled, engineFile } from './compiled.ts';
import { Browser, chromePath } from './devtools.ts';
import type { PageApi } from './drawing.ts';

/** Where the page is, for Chrome: no such host exists, every answer comes from pageFile. */
const ORIGIN = 'http://page.invalid';
const PAGE = `${ORIGIN}/build/page.html`;
/** The app's engine, whatever its file is called. */
const ENGINE = `${ORIGIN}/engine.js`;

/** What the page loads, by its address: itself, and the compiled scripts of this repository. */
function pageFile(url: string): { type: string; content: Buffer } | null {
	if (url === PAGE) return { type: 'text/html', content: fs.readFileSync(path.join(import.meta.dirname, 'page.html')) };
	if (url === ENGINE) return { type: 'text/javascript', content: fs.readFileSync(path.join(compiled('gallery'), engineFile())) };
	const [, folder, file] = /^\/(gallery|build)\/([\w/-]+\.js)$/.exec(url.slice(ORIGIN.length)) ?? [];
	return folder && file ? { type: 'text/javascript', content: fs.readFileSync(path.join(compiled(folder), file)) } : null;
}

type Method = keyof PageApi;

/** The page took longer than it may. */
export class Timeout extends Error { }

export class Chrome {
	/** How long one call may take before Chrome is killed, in ms. */
	private readonly timeout: number;
	private browser: Browser | null = null;

	constructor({ timeout = 60_000 } = {}) {
		this.timeout = timeout;
	}

	static isAvailable(): boolean {
		return chromePath !== null;
	}

	private async start(): Promise<Browser> {
		const browser = await Browser.launch();
		try {
			await browser.answer(pageFile);
			await browser.open(PAGE);
			if (await browser.evaluate('typeof window.api') !== 'object') throw new Error('the page has loaded but offers no api');
		} catch (thrown) {
			browser.kill();
			throw thrown;
		}
		browser.onExit(() => this.forget(browser));
		this.browser = browser;
		return browser;
	}

	private forget(browser: Browser): void {
		if (this.browser === browser) this.browser = null;
	}

	/**
	 * window.api[name](request) in the page. If it takes longer than the timeout Chrome is killed
	 * (a shader that never ends is the one thing the page cannot stop itself) and Timeout is thrown;
	 * the next call starts a new Chrome.
	 */
	async call<Name extends Method>(name: Name, request: Parameters<PageApi[Name]>[0]): Promise<Awaited<ReturnType<PageApi[Name]>>> {
		const browser = this.browser ?? await this.start();
		let timer: NodeJS.Timeout | undefined;
		const limit = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Timeout(`did not finish within ${this.timeout / 1000} s`)), this.timeout);
		});
		try {
			return await Promise.race([browser.evaluate<Awaited<ReturnType<PageApi[Name]>>>(`window.api.${name}(${JSON.stringify(request)})`), limit]);
		} catch (thrown) {
			// Neither a page that hangs nor one that fails is trusted for the next shader.
			browser.kill();
			this.forget(browser);
			throw thrown;
		} finally {
			clearTimeout(timer);
		}
	}

	close(): void {
		this.browser?.kill();
		this.browser = null;
	}
}
