// A headless Chrome and its DevTools protocol. WebGL 2 comes through ANGLE and SwiftShader (software, as on a
// runner without a GPU); there is no network, the profile is empty and the environment without secrets.
// Node's own WebSocket and fetch are all it takes to drive it: no package.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { messageOf } from './text.ts';

/** How long Chrome may take to start, and a page to load, in ms. A limit, not a wait. */
const PATIENCE = 30_000;

/** The Chrome to use: $CHROME, or a Chrome, Chromium or headless shell found on this computer; null if none. */
function findChrome(): string | null {
	if (process.env.CHROME) return process.env.CHROME;
	const candidates = [...playwrightShells(), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
	for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
		for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome-headless-shell']) candidates.push(path.join(dir, name));
	}
	return candidates.find(file => fs.statSync(file, { throwIfNoEntry: false })?.isFile()) ?? null;
}

/** The headless shells that Playwright has downloaded, the newest first. */
function playwrightShells(): string[] {
	const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
	if (!fs.existsSync(cache)) return [];
	const versions = fs.readdirSync(cache).filter(name => name.startsWith('chromium_headless_shell-')).sort().reverse();
	return versions.flatMap(version => ['mac-arm64', 'linux64'].map(system => path.join(cache, version, `chrome-headless-shell-${system}`, 'chrome-headless-shell')));
}

export const chromePath = findChrome();

export interface BrowserOptions {
	/** Exceptions to "no network at all", as --host-resolver-rules has them. */
	hosts?: string;
	/** Another value of --use-angle than `swiftshader`. */
	angle?: string;
	/** More command line flags of Chrome. */
	flags?: string[];
}

interface Waiter {
	resolve(value: unknown): void;
	reject(error: Error): void;
}

type Params = Record<string, unknown>;

/** What Chrome sends: the answer to a call, which has its id, or an event. */
interface Message {
	id?: number;
	result?: unknown;
	error?: { message: string };
	method?: string;
	params?: unknown;
}

interface ExceptionDetails {
	text: string;
	exception?: { description?: string };
}

/** What a page's script threw, as Chrome tells it. */
export const describeException = ({ text, exception }: ExceptionDetails): string => exception?.description ?? text;

/**
 * One Chrome with one page. Whoever waits for it hears when what it waits for can no longer come: the first such
 * event (Chrome exits, the page crashes) fails every call and every wait, now and later.
 */
export class Browser {
	private readonly chrome: ChromeProcess;
	private readonly socket: WebSocket;
	private readonly calls = new Map<number, Waiter>();
	private readonly waits = new Map<string, Waiter>();
	private readonly listeners = new Map<string, (params: never) => void>();
	private lastId = 0;
	private failure: Error | null = null;

	private constructor(chrome: ChromeProcess, socket: WebSocket) {
		this.chrome = chrome;
		this.socket = socket;
		socket.onmessage = event => this.receive(JSON.parse(String(event.data)) as Message);
		socket.onclose = () => this.fail('the connection to chrome closed');
		chrome.onExit(() => this.fail('chrome exited'));
		this.on('Inspector.targetCrashed', () => this.fail('the page crashed'));
	}

	/** Chrome on a blank page. */
	static async launch(options: BrowserOptions = {}): Promise<Browser> {
		const chrome = new ChromeProcess(options);
		try {
			const browser = new Browser(chrome, await connect(await chrome.address()));
			await browser.call('Inspector.enable');
			return browser;
		} catch (thrown) {
			chrome.kill();
			throw thrown;
		}
	}

	private receive({ id, result, error, method, params }: Message): void {
		if (id !== undefined) {
			const call = this.calls.get(id);
			this.calls.delete(id);
			if (error) call?.reject(new Error(error.message));
			else call?.resolve(result);
		} else if (method !== undefined) {
			const wait = this.waits.get(method);
			this.waits.delete(method);
			wait?.resolve(params);
			this.listeners.get(method)?.(params as never);
		}
	}

	/** Nothing more will come, for the reason `message`. */
	fail(message: string): void {
		this.failure ??= new Error(message);
		for (const waiter of [...this.calls.values(), ...this.waits.values()]) waiter.reject(this.failure);
		this.calls.clear();
		this.waits.clear();
	}

	/** Call a method of the protocol. `Result` is what the protocol says it answers. */
	call<Result = unknown>(method: string, params: Params = {}): Promise<Result> {
		return new Promise((resolve, reject) => {
			if (this.failure) {
				reject(this.failure);
				return;
			}
			const id = ++this.lastId;
			this.calls.set(id, { resolve: value => resolve(value as Result), reject });
			this.socket.send(JSON.stringify({ id, method, params }));
		});
	}

	/** The next event of a kind. */
	next(method: string): Promise<unknown> {
		return new Promise((resolve, reject) => {
			if (this.failure) reject(this.failure);
			else this.waits.set(method, { resolve, reject });
		});
	}

	/** Hear every event of a kind. */
	on<Event>(method: string, listener: (event: Event) => void): void {
		this.listeners.set(method, listener);
	}

	/**
	 * Answer everything the page asks for, in place of the network. Modules need it: Chrome does not load them
	 * from file addresses. What `answerTo` has no answer for fails.
	 */
	async answer(answerTo: (url: string) => { type: string; content: Buffer } | null): Promise<void> {
		const respond = async (requestId: string, url: string): Promise<void> => {
			const answer = answerTo(url);
			if (!answer) await this.call('Fetch.failRequest', { requestId, errorReason: 'AddressUnreachable' });
			else await this.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: answer.type }], body: answer.content.toString('base64') });
		};
		this.on<{ requestId: string; request: { url: string } }>('Fetch.requestPaused', ({ requestId, request }) => {
			respond(requestId, request.url).catch(thrown => this.fail(messageOf(thrown)));
		});
		await this.call('Fetch.enable');
	}

	/** Open an address; it is loaded when Chrome says so. */
	async open(url: string): Promise<void> {
		await this.call('Page.enable');
		// Listen first, then navigate.
		const loaded = this.next('Page.loadEventFired');
		await inTime(Promise.all([loaded, this.navigate(url)]), 'the page did not load');
	}

	private async navigate(url: string): Promise<void> {
		const { errorText } = await this.call<{ errorText?: string }>('Page.navigate', { url });
		if (errorText) throw new Error(`the page cannot be opened: ${errorText}`);
	}

	/** The value of an expression in the page, or of the promise it gives. `Value` is what the page's code is known to give. */
	async evaluate<Value = unknown>(expression: string): Promise<Value> {
		const answer = await this.call<{ result: { value: Value }; exceptionDetails?: ExceptionDetails }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (answer.exceptionDetails) throw new Error(describeException(answer.exceptionDetails));
		return answer.result.value;
	}

	onExit(listener: () => void): void {
		this.chrome.onExit(listener);
	}

	kill(): void {
		this.socket.close();
		this.chrome.kill();
	}
}

/** The process, and a profile that goes with it. */
class ChromeProcess {
	private readonly profile: string;
	private readonly child: childProcess.ChildProcessByStdio<null, null, Readable>;

	constructor({ hosts = '', angle = 'swiftshader', flags = [] }: BrowserOptions) {
		if (!chromePath) throw new Error('no Chrome found; set CHROME to its path');
		this.profile = fs.mkdtempSync(path.join(os.tmpdir(), 'community-chrome-'));
		const isShell = chromePath.includes('headless-shell');
		// Chrome starts on a blank page; the page itself is navigated to once we listen for its load event.
		const args = [
			isShell ? '--headless' : '--headless=new', '--remote-debugging-port=0', `--use-angle=${angle}`, '--use-gl=angle',
			'--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--hide-scrollbars', '--no-first-run',
			'--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update',
			// HOME is the empty profile, so macOS has no keychain there, and Chrome (seen in 159) loads nothing while it asks for one.
			'--use-mock-keychain',
			`--host-resolver-rules=MAP * ~NOTFOUND${hosts}`, ...flags, `--user-data-dir=${this.profile}`, 'about:blank',
		];
		// No secrets: Chrome gets a path and a temporary home, nothing else.
		const env = { PATH: process.env.PATH, HOME: this.profile, TMPDIR: os.tmpdir() };
		this.child = childProcess.spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'], env });
	}

	/** Where its DevTools are, which it writes when it has started. */
	address(): Promise<URL> {
		let said = '';
		const started = new Promise<URL>((resolve, reject) => {
			this.child.stderr.on('data', chunk => {
				said += chunk;
				const address = /ws:\/\/[^\s]+/.exec(said)?.[0];
				if (address) resolve(new URL(address));
			});
			this.child.on('error', reject);
			this.onExit(() => reject(new Error(`chrome exited: ${said.slice(-400)}`)));
		});
		return inTime(started, 'chrome did not start');
	}

	onExit(listener: () => void): void {
		this.child.on('exit', listener);
	}

	kill(): void {
		this.child.kill('SIGKILL');
		try {
			fs.rmSync(this.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
		} catch {
			// Chrome still wrote to it; it is in the temporary folder.
		}
	}
}

/** Connect to the page of the Chrome whose DevTools are at `address`. */
async function connect(address: URL): Promise<WebSocket> {
	const answer = await fetch(`http://127.0.0.1:${address.port}/json`);
	const targets = await answer.json() as { type: string; webSocketDebuggerUrl: string }[];
	const page = targets.find(target => target.type === 'page');
	if (!page) throw new Error('chrome has no page');
	const socket = new WebSocket(page.webSocketDebuggerUrl);
	await new Promise<void>((resolve, reject) => {
		socket.onopen = () => resolve();
		socket.onerror = () => reject(new Error('chrome does not answer'));
	});
	return socket;
}

async function inTime<T>(promise: Promise<T>, otherwise: string): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const limit = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(otherwise)), PATIENCE);
	});
	try {
		return await Promise.race([promise, limit]);
	} finally {
		clearTimeout(timer);
	}
}
