// What the build asks of a shader: checks over time and pictures, drawn by the engine that the gallery runs
// shaders with. Driven by build/chrome.ts through window.api; every call opens the shader anew.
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

/** So many frames are given to the GPU before it is waited for. */
const MOST_WAITING = 30;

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
}

/** Draw a shader from its beginning, and say after each frame which it was; close it whatever happens. */
async function drawFrames<Result>({ job, size, rate, script, last }: Drawing, use: (frames: Iterable<number>, engine: Engine) => Result): Promise<Result> {
	const moments = new Moments(script);
	const engine = await Engine.open(document.createElement('canvas'), job, await loaded, { size, now: moments.now, wallClock: moments.wallClock, isLive: false, keepsFrame: true });
	function* frames(): Iterable<number> {
		yield 0;   // drawn when it was opened
		for (let frame = 1; frame <= last; frame++) {
			moments.go(frame / rate, engine, size);
			engine.frame();
			yield frame;
		}
	}
	try {
		return use(frames(), engine);
	} finally {
		engine.close();
	}
}

const check = ({ seconds, ...request }: CheckRequest): Promise<CheckResult> => drawFrames({ ...request, last: Math.round(seconds * request.rate) }, (frames, engine) => {
	const measured = Array.from(frames, () => measure(engine.read()));
	return { stats: measured.map(({ stats }) => stats), changes: busiestSecond(measured.map(({ luminance }) => luminance), request.rate) };
});

async function takePictures({ sizes, at, ...request }: PicturesRequest): Promise<{ pictures: string[] }> {
	const pictures: string[] = [];
	for (const size of sizes) {
		const pixels = await drawFrames({ ...request, size, last: Math.round(at * request.rate) }, (frames, engine) => {
			for (const frame of frames) if (frame % MOST_WAITING === MOST_WAITING - 1) engine.read();
			return engine.read();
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
