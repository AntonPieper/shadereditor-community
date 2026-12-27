// The picture an author brings of a shader that the build cannot draw in time: the first one the README.md of the
// shader's folder shows. It comes from a stranger, so it is looked at here before anybody decodes it; the page
// decodes it and writes it anew (page.ts), and nothing of the file itself becomes a picture of the site.
import { pictureSize } from './contents.ts';
import type { OwnMime } from './drawing.ts';
import { firstPicture } from './explanation.ts';
import { PICTURE_PIXELS } from './project.ts';
import type { Size } from '../format/run.ts';
import type { Sandbox } from './sandbox.ts';
import { oneLine } from './text.ts';

/** The fewest pixels of a side: the square picture's. */
const SMALLEST = 144;

/** null: the shader brings none. `problem`: what is wrong with the one it brings. */
export type OwnPicture = { path: string; mime: OwnMime; bytes: Buffer } | { problem: string } | null;

/** `files` is the shader's ZIP, which limits what a picture may weigh; `mostFiles` is the most the app opens in one. */
export function ownPicture(folder: Sandbox, rel: string, files: ReadonlyMap<string, Buffer>, mostFiles: number): OwnPicture {
	const shown = firstPicture(folder, rel);
	if (!shown) return null;
	const name = 'path' in shown ? shown.path : shown.target;
	const problem = (why: string): OwnPicture => ({ problem: oneLine(`${name}: ${why}`) });
	if (!('path' in shown)) return problem(shown.why);
	const bytes = files.get(shown.path);
	if (!bytes) return problem(`it is not in the ZIP of the shader, which holds at most 4 MiB and ${mostFiles} files`);
	const mime = typeOf(bytes);
	const size = mime && sizeOf(mime, bytes);
	if (!mime || !size) return problem('it is not a PNG, JPEG or WebP picture');
	const [width, height] = size;
	if (width < SMALLEST || height < SMALLEST) return problem(`it is ${width}x${height}, smaller than ${SMALLEST}x${SMALLEST}`);
	if (width * height > PICTURE_PIXELS) return problem(`it is ${width}x${height}, more than the limit of ${PICTURE_PIXELS} pixels`);
	return { path: shown.path, mime, bytes };
}

/** By what the file begins with, whatever it is called. */
function typeOf(bytes: Buffer): OwnMime | null {
	const at = (from: number, text: string): boolean => bytes.toString('latin1', from, from + text.length) === text;
	if (at(0, '\x89PNG\r\n\x1a\n') && at(12, 'IHDR')) return 'image/png';
	if (at(0, '\xff\xd8\xff')) return 'image/jpeg';
	return at(0, 'RIFF') && at(8, 'WEBP') ? 'image/webp' : null;
}

function sizeOf(mime: OwnMime, bytes: Buffer): Size | null {
	return mime === 'image/webp' ? webpSize(bytes) : pictureSize(mime, bytes);
}

/** A WebP says its size in its first chunk: lossy, lossless or extended. */
function webpSize(bytes: Buffer): Size | null {
	if (bytes.length < 30) return null;
	const chunk = bytes.toString('latin1', 12, 16);
	if (chunk === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
	if (chunk === 'VP8L') {
		const bits = bytes.readUInt32LE(21);
		return [(bits & 0x3fff) + 1, (bits >>> 14 & 0x3fff) + 1];
	}
	return chunk === 'VP8X' ? [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1] : null;
}
