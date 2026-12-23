// What the build asks of a shader: its pictures, drawn by the engine that the gallery runs
// shaders with. Driven by build/chrome.ts through window.api; every call opens the shader anew.
import type { Size } from '../../format/run.ts';
import { CannotOpen, Engine, type AppModule } from '../../gallery/engine.ts';
import type { Refused, PageApi, PicturesRequest } from '../drawing.ts';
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

async function takePictures({ sizes, latest, ...request }: PicturesRequest): Promise<{ pictures: string[] }> {
	const pictures: string[] = [];
	let until = performance.now();
	for (const size of sizes) {
		until += latest;   // what one takes too long is the next one's loss
		pictures.push(await toWebp(await drawUntil(request, size, until), size));
	}
	return { pictures };
}

/** Draw a shader from its beginning, and give the pixels of the last frame; close it whatever happens. */
async function drawUntil({ job, rate, script, at }: Omit<PicturesRequest, 'sizes' | 'latest'>, size: Size, until: number): Promise<Uint8Array> {
	const moments = new Moments(script);
	const engine = await Engine.open(document.createElement('canvas'), job, await loaded, { size, now: moments.now, wallClock: moments.wallClock, isLive: false, keepsFrame: true });
	try {
		let pixels = engine.read();   // the frame it was opened with
		for (let frame = 1; frame <= at * rate && performance.now() < until; frame++) {
			moments.go(frame / rate, engine, size);
			engine.frame();
			pixels = engine.read();   // waits for the GPU, so that the clock is right
		}
		return pixels;
	} finally {
		engine.close();
	}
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
