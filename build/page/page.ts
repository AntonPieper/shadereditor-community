// What the build asks of a shader: checks over time and pictures, drawn by the engine that the gallery runs
// shaders with. Driven by build/chrome.ts through window.api; a shader stays open until another is asked for,
// and begins anew for every drawing.
import type { Job, Size } from '../../format/run.ts';
import { CannotOpen, Engine, type AppModule } from '../../gallery/engine.ts';
import type { CheckRequest, CheckResult, Refused, PageApi, PicturesRequest, Script } from '../drawing.ts';
import { busiestSecond, measure } from './measure.ts';
import { Moments } from './moment.ts';

declare global {
	interface Window {
		api: PageApi;
	}
}

/** The app's engine, where build/chrome.ts has it. */
const ENGINE = '/engine.js';
const loaded = import(ENGINE) as Promise<AppModule>;

/** The app draws startRandom once for each start. Here it is the same in every build. */
Math.random = () => 0.314;

window.api = {
	check: request => orFailure(check(request)),
	pictures: request => orFailure(takePictures(request)),
};

/** A shader that the app refuses is an answer; anything else is thrown. */
async function orFailure<Result>(result: Promise<Result>): Promise<Result | Refused> {
	try {
		return await result;
	} catch (thrown) {
		if (thrown instanceof CannotOpen && thrown.refusals.length) return { refusals: thrown.refusals };
		throw thrown;
	}
}

interface Drawing {
	job: Job;
	size: Size;
	rate: number;
	script: Script | null;
	/** The last frame that is drawn; frame k is drawn at k / rate seconds. */
	last: number;
	/** No frame is begun later than this many ms, but for the first `least` ones. */
	budget: number;
	least: number;
	/** When the budget is used up, the last frame is drawn next. */
	jumps: boolean;
}

interface Opened {
	/** Its Job, in JSON. */
	job: string;
	engine: Engine;
	moments: Moments;
	size: Size;
}

/** The shader that was drawn last, still open: compiling one can take longer than drawing it. */
let opened: Opened | null = null;

/** The engine with the first frame of a shader drawn: a new one, or the one that has it, begun again. */
async function begin(job: Job, size: Size, script: Script | null): Promise<Opened> {
	const key = JSON.stringify(job);
	if (opened?.job === key) {
		const { engine, moments } = opened;
		moments.restart(script, engine, opened.size);
		engine.resize(size);
		opened.size = size;
		engine.restart();
		engine.frame();
		if (!engine.isRefused) return opened;
	}
	opened?.engine.close();
	opened = null;
	const moments = new Moments(script);
	const engine = await Engine.open(document.createElement('canvas'), job, await loaded, { size, now: moments.now, wallClock: moments.wallClock, isLive: false, keepsFrame: true });
	opened = { job: key, engine, moments, size };
	return opened;
}

/** Draw a shader from its beginning, and say after each frame which it was. `use` reads every frame: only then is it known how long it took. */
async function drawFrames<Result>({ job, size, rate, script, last, budget, least, jumps }: Drawing, use: (frames: Iterable<number>, engine: Engine) => Result): Promise<Result> {
	const { engine, moments } = await begin(job, size, script);
	const until = performance.now() + budget;
	function* frames(): Iterable<number> {
		yield 0;   // drawn when it began
		for (let frame = 1; frame <= last; frame++) {
			if (frame >= least && performance.now() > until) {
				if (!jumps) return;
				frame = last;
			}
			moments.go(frame / rate, engine, size);
			engine.frame();
			yield frame;
		}
	}
	return use(frames(), engine);
}

const check = ({ seconds, ...request }: CheckRequest): Promise<CheckResult> => drawFrames({ ...request, last: Math.round(seconds * request.rate), jumps: false }, (frames, engine) => {
	const measured = Array.from(frames, () => measure(engine.read()));
	return { stats: measured.map(({ stats }) => stats), changes: busiestSecond(measured.map(({ luminance }) => luminance), request.rate) };
});

async function takePictures({ sizes, at, budget, ...request }: PicturesRequest): Promise<{ pictures: string[] }> {
	const pictures: string[] = [];
	for (const size of sizes) {
		const pixels = await drawFrames({ ...request, size, last: Math.round(at * request.rate), budget: budget / sizes.length, least: 1, jumps: true }, (frames, engine) => {
			let shown: Uint8Array = new Uint8Array();
			for (const _ of frames) shown = engine.read();
			return shown;
		});
		pictures.push(await toWebp(pixels, size));
	}
	return { pictures };
}

/** A picture whose bottom row comes first, as WebP in base64. */
async function toWebp(pixels: Uint8Array, [width, height]: Size): Promise<string> {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d');
	if (!context) throw new Error('no 2D canvas');
	const image = context.createImageData(width, height);
	const bytesOfRow = width * 4;
	for (let row = 0; row < height; row++) {
		const below = height - 1 - row;
		image.data.set(pixels.subarray(below * bytesOfRow, (below + 1) * bytesOfRow), row * bytesOfRow);
	}
	context.putImageData(image, 0, 0);
	const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
	const bytes = new Uint8Array(await blob.arrayBuffer());
	return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}
