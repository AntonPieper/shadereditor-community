// What the build asks of a shader: checks over time and pictures, drawn by the engine that the gallery runs
// shaders with. Driven by build/chrome.ts through window.api; every call opens the shader anew.
import type { Job, Size } from '../../format/run.ts';
import { CannotOpen } from '../../gallery/engine/engine.ts';
import { open, type GlShader } from '../../gallery/engine/shader.ts';
import type { CheckRequest, CheckResult, CompileFailure, PageApi, PicturesRequest } from '../drawing.ts';
import { busiestSecond, measure } from './measure.ts';
import { momentAt } from './moment.ts';

declare global {
	interface Window {
		api: PageApi;
	}
}

/** So many frames are given to the GPU before it is waited for. */
const MOST_WAITING = 30;

window.api = {
	check: request => orFailure(check(request)),
	pictures: request => orFailure(takePictures(request)),
};

/** A shader that the driver refuses is an answer; anything else is thrown. */
async function orFailure<Result>(result: Promise<Result>): Promise<Result | CompileFailure> {
	try {
		return await result;
	} catch (thrown) {
		if (thrown instanceof CannotOpen && thrown.errors.length) return { errors: thrown.errors };
		throw thrown;
	}
}

/** Open a shader, use it, and close it whatever happens. */
async function withShader<Result>(job: Job, size: Size, rate: number, use: (shader: GlShader) => Result): Promise<Result> {
	const shader = await open(document.createElement('canvas'), job, size, rate);
	try {
		return use(shader);
	} finally {
		shader.close();
	}
}

/** Frame k is drawn at k / rate seconds, with the same values as for the pictures. */
const check = ({ job, size, rate, seconds, script }: CheckRequest): Promise<CheckResult> => withShader(job, size, rate, shader => {
	const measured = Array.from({ length: Math.round(seconds * rate) + 1 }, (_, frame) => {
		shader.drawPasses(momentAt(frame / rate, script));
		return measure(shader.read());
	});
	return { stats: measured.map(({ stats }) => stats), changes: busiestSecond(measured.map(({ luminance }) => luminance), rate) };
});

async function takePictures({ job, sizes, at, rate, script }: PicturesRequest): Promise<{ pictures: string[] }> {
	const pictures: string[] = [];
	for (const size of sizes) {
		const pixels = await withShader(job, size, rate, shader => {
			const last = Math.round(at * rate);
			for (let frame = 0; frame <= last; frame++) {
				shader.drawPasses(momentAt(frame / rate, script));
				if (frame % MOST_WAITING === MOST_WAITING - 1) shader.finish();
			}
			return shader.read();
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
