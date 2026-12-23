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

export interface PageApi {
	/** Draw the shader from its beginning: WebP pictures of it, one for each size, in base64. */
	pictures(request: PicturesRequest): Promise<{ pictures: string[] } | Refused>;
}
