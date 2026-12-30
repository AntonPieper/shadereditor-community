// What the build asks of a shader: its pictures, drawn by the engine that the gallery runs
// shaders with. Driven by build/chrome.ts through window.api: `open` builds the shader's programs and draws its first
// frame, `pictures` draws the pictures with that engine, each from the shader's beginning. Two calls, because each has
// its own limit (chrome.ts): building may take long, drawing may not.
import type { Size } from '../../format/run.ts';
import { CannotOpen, Engine, type AppModule } from '../../gallery/engine.ts';
import type { Refused, PageApi, PictureRequest, PicturesRequest } from '../drawing.ts';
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
	picture,
	open: request => orFailure(open(request)),
	pictures: () => orFailure(takePictures()),
};

/** Everything that draws. Without these a program is built and never run, which the software renderer pays for dearly. */
const DRAWS = ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements'] as const;

/** A shader that the app refuses is an answer; anything else is thrown. */
async function orFailure<Result>(result: Promise<Result>): Promise<Result | Refused> {
	try {
		return await result;
	} catch (thrown) {
		if (thrown instanceof CannotOpen && thrown.refusals.length) return { refusals: thrown.refusals };
		throw thrown;
	}
}

/** The shader that `open` opened, for `pictures`. */
let opened: { engine: Engine; moments: Moments; request: PicturesRequest } | null = null;

async function open(request: PicturesRequest): Promise<Record<never, never>> {
	const { job, script, sizes: [size] } = request;
	if (!size) throw new Error('no size');
	const moments = new Moments(script);
	const engine = await Engine.open(document.createElement('canvas'), job, await loaded, { size, now: moments.now, wallClock: moments.wallClock, isLive: false, keepsFrame: true });
	engine.read();   // waits for the GPU, which builds what the frame needs
	opened = { engine, moments, request };
	return {};
}

async function check({ job, sizes: [size] }: PicturesRequest): Promise<Record<never, never>> {
	if (!size) throw new Error('no size');
	const context: Record<typeof DRAWS[number], unknown> = WebGL2RenderingContext.prototype;
	const drawing = DRAWS.map(name => context[name]);
	for (const name of DRAWS) context[name] = () => {};
	try {
		const moments = new Moments(null);
		(await Engine.open(document.createElement('canvas'), job, await loaded, { size, now: moments.now, wallClock: moments.wallClock, isLive: false })).close();
	} finally {
		DRAWS.forEach((name, index) => { context[name] = drawing[index]; });
	}
	return {};
}

async function picture({ mime, b64, sizes }: PictureRequest): Promise<{ pictures: string[] } | { problem: string }> {
	const bytes = Uint8Array.from(atob(b64), letter => letter.charCodeAt(0));
	let decoded: ImageBitmap;
	try {
		decoded = await createImageBitmap(new Blob([bytes], { type: mime }));
	} catch {
		return { problem: 'it cannot be decoded' };
	}
	const pictures: string[] = [];
	for (const [width, height] of sizes) {
		const [canvas, context] = surface([width, height]);
		context.fillRect(0, 0, width, height);   // black behind what is clear
		// As large as it must be to cover, the middle of it.
		const scale = Math.max(width / decoded.width, height / decoded.height);
		context.imageSmoothingQuality = 'high';
		context.drawImage(decoded, (width - decoded.width * scale) / 2, (height - decoded.height * scale) / 2, decoded.width * scale, decoded.height * scale);
		pictures.push(await encode(canvas));
	}
	decoded.close();
	return { pictures };
}

function surface([width, height]: Size): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d');
	if (!context) throw new Error('no 2D canvas');
	return [canvas, context];
}

async function takePictures(): Promise<{ pictures: string[] }> {
	if (!opened) throw new Error('no shader is open');
	const { engine, moments, request: { sizes, latest, rate, at } } = opened;
	opened = null;
	const pictures: string[] = [];
	try {
		let until = performance.now();
		for (const [index, size] of sizes.entries()) {
			until += latest;   // what one takes too long is the next one's loss
			if (index) beginAgain(engine, moments, size);
			let pixels = engine.read();   // the first frame
			await taskEnds();
			for (let frame = 1; frame <= at * rate && performance.now() < until; frame++) {
				moments.go(frame / rate, engine, size);
				engine.frame();
				pixels = engine.read();   // waits for the GPU, so that the clock is right
				await taskEnds();
			}
			pictures.push(await toWebp(pixels, size));
		}
	} finally {
		engine.close();
	}
	return { pictures };
}

/**
 * The engine hears where a world's window goes, and how many turns a loop makes, with fences, which pass only in a later
 * task: without one after each frame a window never moves and a loop with turns= makes its most.
 */
const taskEnds = (): Promise<void> => new Promise(done => setTimeout(done));

/** The shader from its beginning at another size, its programs kept; draws the first frame. */
function beginAgain(engine: Engine, moments: Moments, size: Size): void {
	moments.begin();
	engine.resize(size);
	engine.restart();
	engine.frame();
	if (engine.isRefused) throw new CannotOpen('compile', engine.refusals);
}

/** A picture whose bottom row comes first, as WebP in base64. */
async function toWebp(pixels: Uint8Array, [width, height]: Size): Promise<string> {
	const [canvas, context] = surface([width, height]);
	const image = context.createImageData(width, height);
	const bytesOfRow = width * 4;
	for (let row = 0; row < height; row++) {
		const below = height - 1 - row;
		image.data.set(pixels.subarray(below * bytesOfRow, (below + 1) * bytesOfRow), row * bytesOfRow);
	}
	context.putImageData(image, 0, 0);
	return encode(canvas);
}

async function encode(canvas: OffscreenCanvas): Promise<string> {
	const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
	const bytes = new Uint8Array(await blob.arrayBuffer());
	return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}
