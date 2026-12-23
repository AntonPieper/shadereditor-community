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

interface Request {
	job: Job;
	/** Frames a second. */
	rate: number;
	/** What the finger does; null for none. */
	script: Script | null;
	/** How long it may be drawn, in ms: a slow shader is drawn for fewer frames. */
	budget: number;
}

export interface CheckRequest extends Request {
	size: Size;
	seconds: number;
	/** The frames that are drawn however long they take. */
	least: number;
}

export interface PicturesRequest extends Request {
	/** The second they are taken at. */
	at: number;
	sizes: Size[];
}

/** What a frame is, in numbers. */
export type FrameStats = [
	/** The widest spread of any channel, 0..255. */
	range: number,
	/** The mean and the standard deviation of the brightness, 0..1. */
	mean: number,
	deviation: number,
	/** The mean of each channel, 0..255. */
	red: number,
	green: number,
	blue: number,
];

export interface CheckResult {
	/** One for each frame that was drawn: all of them, or as many as the budget allowed. */
	stats: FrameStats[];
	/** How often the brightness changes back or forth in the busiest second; flashes are half of it. */
	changes: number;
}

/** The app's engine refuses the shader: what is wrong with it, as "Ink/main.frag:3: …". */
export interface Refused {
	refusals: string[];
}

export interface PageApi {
	/** Draw the shader from its beginning, small, and measure every frame. */
	check(request: CheckRequest): Promise<CheckResult | Refused>;
	/** WebP pictures of the shader, one for each size, in base64. */
	pictures(request: PicturesRequest): Promise<{ pictures: string[] } | Refused>;
}
