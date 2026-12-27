// The app's loader as a process that reads one shader after the other (java/reader). It is asked for a shader by its
// path, asks back for every file it wants to read, and answers with what the app says. So a file of an author's is
// opened in one place only, the sandbox, and the process neither reads nor writes anything.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Picture, Plan } from '../format/run.ts';
import { javaTool, loaderClasses, loaderVersion, NO_JAVA, READER_CLASS } from './app.ts';

/** What the loader gets for a path: the file, null when there is none, or why it cannot be read. */
export type FileAnswer = Buffer | null | { failed: string };

/** What a loader reads a shader through. */
export interface Files {
	read(path: string): FileAnswer;
	/** The names in a folder, each with a zero after it, and a slash before that if it is a folder's. */
	list(path: string): FileAnswer;
}

/** A line of a file: 0 is the file as a whole, and null what no file is to blame for. */
export interface LoadError {
	file: string | null;
	line: number;
	message: string;
}

/** A shader the app runs, as SiteLoader.java writes it. Paths are in NFC. */
export interface Told {
	errors?: undefined;
	/** Everything it is made of, and its libraries whole. */
	files: string[];
	/** The manifests its libraries need, by path, as the app shares them. */
	manifests: Record<string, string>;
	/** The most files of a ZIP that the app opens. */
	mostFiles: number;
	/** What it reads that the app makes a texture of: `microphone`, `sound`. */
	words: string[];
	/** Its programs with the comments left out. */
	code: string;
	/** How many passes are drawn in each frame. */
	framePasses: number;
	/** What the app warns of, though it runs. */
	warnings: LoadError[];
	plan: Plan;
	pictures: Omit<Picture, 'b64'>[];
	pictureUses: { path: string; cube: boolean; file: string; line: number }[];
}

/** A shader the app refuses: the first of its errors, and how many there are. */
export interface Refused {
	errors: LoadError[];
	count: number;
	/** The loader did not get to the end of it. */
	hung?: true;
}

/** The numbers of Pipe.java. */
const ASK = 0;
const LIST = 2;
const ABSENT = 0;
const CONTENT = 1;
const FAILED = 2;

/** The process ended before it answered. */
class Died extends Error { }

/** It took longer than it may, and was ended. */
class Hung extends Error { }

export class Loader {
	/** Changes when its answers may. */
	readonly version = loaderVersion();
	private readonly classes = loaderClasses(this.version);
	/** How long one shader may take before the process is killed, in ms. */
	private readonly timeout: number;
	private process: ReaderProcess | null = null;

	constructor({ timeout = 20_000 } = {}) {
		this.timeout = timeout;
	}

	/**
	 * Read the shader whose running file is `entry`; `files` gives what it is made of. One at a time. A shader that takes too
	 * long, or that the process dies of twice, is refused, and the next one gets a new process.
	 */
	read(entry: string, files: Files): Promise<Told | Refused> {
		return this.ask(entry, files);
	}

	/** Whether the app could add the library in the folder `name` of `files`, with those it needs in its `lib/`, or why not. */
	library(name: string, files: Files): Promise<{ errors?: undefined } | Refused> {
		return this.ask(`${name}/`, files);
	}

	private async ask<Answer>(entry: string, files: Files): Promise<Answer | Refused> {
		for (let attempt = 1; attempt <= 2; attempt++) {
			try {
				return await this.askOnce<Answer>(entry, files);
			} catch (thrown) {
				this.close();
				if (thrown instanceof Hung) break;
				if (!(thrown instanceof Died)) throw thrown;
			}
		}
		return { errors: [{ file: entry, line: 0, message: 'the app\'s loader does not get to the end of it' }], count: 1, hung: true };
	}

	private async askOnce<Answer>(entry: string, files: Files): Promise<Answer | Refused> {
		const reader = this.process ??= new ReaderProcess(this.classes);
		const timer = setTimeout(() => reader.stop(new Hung()), this.timeout);
		try {
			reader.send(framed(entry));
			for (;;) {
				const kind = (await reader.take(1)).readUInt8();
				const text = (await reader.take((await reader.take(4)).readUInt32BE())).toString('utf8');
				if (kind !== ASK && kind !== LIST) return JSON.parse(text) as Answer | Refused;
				reader.send(answerTo(kind === ASK ? files.read(text) : files.list(text)));
			}
		} finally {
			clearTimeout(timer);
		}
	}

	close(): void {
		this.process?.stop(new Died());
		this.process = null;
	}
}

function answerTo(file: FileAnswer): Buffer {
	if (file === null) return Buffer.of(ABSENT);
	if (Buffer.isBuffer(file)) return Buffer.concat([Buffer.of(CONTENT), framed(file)]);
	return Buffer.concat([Buffer.of(FAILED), framed(file.failed)]);
}

function framed(content: string | Buffer): Buffer {
	const bytes = Buffer.from(content);
	const length = Buffer.alloc(4);
	length.writeUInt32BE(bytes.length);
	return Buffer.concat([length, bytes]);
}

class ReaderProcess {
	private readonly child: ChildProcessWithoutNullStreams;
	private readonly chunks: Buffer[] = [];
	private size = 0;
	private end: Error | null = null;
	/** Called when there is more to take, or nothing will come any more. */
	private wake = (): void => {};

	constructor(classes: string) {
		// Out of memory it ends, rather than to go on in an unknown state. The other option keeps it from writing a file.
		const options = ['-XX:+ExitOnOutOfMemoryError', '-XX:-UsePerfData'];
		this.child = spawn(javaTool('java'), [...options, '-cp', classes, READER_CLASS], { env: { PATH: process.env.PATH }, stdio: 'pipe' });
		this.child.stdout.on('data', (chunk: Buffer) => {
			this.chunks.push(chunk);
			this.size += chunk.length;
			this.wake();
		});
		this.child.stderr.resume();
		this.child.stdin.on('error', () => {});   // it ended: `close` says so
		this.child.on('error', () => this.finish(new Error(NO_JAVA)));
		this.child.on('close', () => this.finish(new Died()));
	}

	private finish(end: Error): void {
		this.end ??= end;
		this.wake();
	}

	send(bytes: Buffer): void {
		this.child.stdin.write(bytes);
	}

	/** The next `count` bytes it writes. */
	async take(count: number): Promise<Buffer> {
		while (this.size < count) {
			if (this.end) throw this.end;
			await new Promise<void>(resolve => this.wake = resolve);
		}
		const bytes = Buffer.concat(this.chunks);
		this.chunks.length = 0;
		this.chunks.push(bytes.subarray(count));
		this.size -= count;
		return bytes.subarray(0, count);
	}

	stop(why: Error): void {
		this.finish(why);
		this.child.kill('SIGKILL');
	}
}
