// What the build asks of its page (page.html), and what it answers: the two sides of window.api.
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
}

export interface CheckRequest extends Request {
	size: Size;
	seconds: number;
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
	/** One for each frame. */
	stats: FrameStats[];
	/** How often the brightness changes back or forth in the busiest second; flashes are half of it. */
	changes: number;
}

/** What the driver says of a pass that does not compile. */
export interface CompileError {
	pass: string;
	log: string;
}

export interface CompileFailure {
	errors: CompileError[];
}

export interface PageApi {
	/** Draw the shader from its beginning, small, and measure every frame. */
	check(request: CheckRequest): Promise<CheckResult | CompileFailure>;
	/** WebP pictures of the shader, one for each size, in base64. */
	pictures(request: PicturesRequest): Promise<{ pictures: string[] } | CompileFailure>;
}
