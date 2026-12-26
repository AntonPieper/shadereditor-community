// What the build asks of its page (page/page.ts), and what it answers: the two sides of window.api.
import type { Job, Size } from '../format/run.ts';

/** A finger on the surface from one second to another, along a path in 0..1 of the surface, y up. */
export interface Stroke {
	from: number;
	to: number;
	path: [x: number, y: number][];
}

export interface Script {
	touches: Stroke[];
}

export interface PicturesRequest {
	job: Job;
	/** Frames a second. */
	rate: number;
	/** What the finger does; null for none. */
	script: Script | null;
	/** The second they are taken at. */
	at: number;
	/** After so many ms for each picture no further frame is drawn: the last one is taken. */
	latest: number;
	sizes: Size[];
}

/** The app's engine refuses the shader: what is wrong with it, as "Ink/main.frag:3: …". */
export interface Refused {
	refusals: string[];
}

/** The types a picture of an author's may have. */
export type OwnMime = 'image/png' | 'image/jpeg' | 'image/webp';

export interface PictureRequest {
	mime: OwnMime;
	b64: string;
	sizes: Size[];
}

export interface PageApi {
	/** Build the shader's programs, and draw nothing: whether the app's engine takes it. */
	check(request: PicturesRequest): Promise<object | Refused>;
	/** An author's picture written anew: WebP for each size, cut to its shape, in base64; or that it cannot be decoded. */
	picture(request: PictureRequest): Promise<{ pictures: string[] } | { problem: string }>;
	/** Build the shader's programs and draw its first frame, at the first of the sizes. */
	open(request: PicturesRequest): Promise<object | Refused>;
	/** Of the open shader: WebP pictures of it, one for each size, each drawn from its beginning, in base64. */
	pictures(): Promise<{ pictures: string[] } | Refused>;
}
