// What the bytes of a file are: a picture the app reads, text, or neither; told from the bytes, not from the name.
import type { Image, Size } from '../format/run.ts';

export interface Picture {
	kind: 'picture';
	mime: Image['mime'];
	bytes: Buffer;
}

export interface Text {
	kind: 'text';
	/** Without a byte order mark, lines ended by "\n". */
	text: string;
}

export type Contents = Picture | Text | { kind: 'other' };

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG = Buffer.from('ffd8ff', 'hex');

export function contentsOf(bytes: Buffer): Contents {
	if (startsWith(bytes, PNG)) return { kind: 'picture', mime: 'image/png', bytes };
	if (startsWith(bytes, JPEG)) return { kind: 'picture', mime: 'image/jpeg', bytes };
	try {
		const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		return { kind: 'text', text: text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') };
	} catch {
		return { kind: 'other' };
	}
}

const startsWith = (bytes: Buffer, start: Buffer): boolean => bytes.length > start.length && bytes.subarray(0, start.length).equals(start);

/** The size of a picture without decoding it; null when its header cannot be read. */
export function pictureSize({ mime, bytes }: Picture): Size | null {
	if (mime === 'image/jpeg') return jpegSize(bytes);
	return bytes.length >= 24 ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : null;
}

/** A JPEG says its size in its first frame marker (SOF). */
function jpegSize(bytes: Buffer): Size | null {
	let at = 2;
	while (at + 9 < bytes.length) {
		const marker = bytes.readUInt8(at + 1);
		if (bytes.readUInt8(at) !== 0xff || marker === 0xff) at++;
		else if (isFrame(marker)) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
		else if (standsAlone(marker)) at += 2;
		else at += 2 + bytes.readUInt16BE(at + 2);
	}
	return null;
}

/** SOF0 to SOF15, without the three markers among them that are something else: DHT, JPG and DAC. */
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

/** SOI, RST0 to RST7 and TEM have no length after them. */
const standsAlone = (marker: number): boolean => marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01;
