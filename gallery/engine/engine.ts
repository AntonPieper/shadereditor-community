// What the player knows of an engine: open a shader on a canvas, draw its frames, resize it, close it, and why it
// did not open. The one there is draws with WebGL 2 (shader.ts).
import type { CompileError, Job, Size } from '../../format/run.ts';

/** A point of the surface, 0..1 from left to right and from bottom to top. */
export type Point = [x: number, y: number];

export interface Finger {
	at: Point;
	/** Where it came down. */
	start: Point;
}

export interface Clock {
	year: number;
	/** January is 0. */
	month: number;
	day: number;
	/** Since midnight, with their fraction. */
	seconds: number;
}

/** What a frame is drawn for: everything a shader can read that changes while it runs. */
export interface Moment {
	/** Seconds since the shader began. */
	time: number;
	/** The fingers that are down, in the order they came. */
	fingers: readonly Finger[];
	/** The first finger, or the last one there was. */
	lastFinger: Finger | null;
	clock: Clock;
	/** What the sensors say now, by the name of the uniform; what is not there, the stand-in says. */
	phone?: Readonly<Record<string, number[]>>;
	/** The camera, where it has a picture. */
	camera?: HTMLVideoElement;
	/** Frames a second, as counted; the engine's own rate where nobody counts. */
	frameRate?: number;
}

/** A frame the GPU was given. */
export interface GivenFrame {
	/** Whether the GPU is through with it. */
	isDone(): boolean;
}

/** A shader that is open on a canvas. */
export interface OpenShader {
	/** The uniforms of the app that its passes declare and use. */
	readonly uses: ReadonlySet<string>;
	/** Back to the beginning: every history holds its initial content again. */
	restart(): void;
	/** Another size of the surface, in pixels. What the passes held is kept. */
	resize(size: Size): void;
	/** Draw the frame of a moment and show it on the canvas. */
	draw(moment: Moment): GivenFrame;
	/** Let go of everything. The canvas is of no more use. */
	close(): void;
}

/**
 * Open a shader on a canvas of its own. `rate` is how many frames a second are meant to be drawn.
 * Throws CannotOpen.
 */
export type OpenEngine = (canvas: HTMLCanvasElement, job: Job, size: Size, rate: number) => Promise<OpenShader>;

/** Why there is no open shader: the browser has no WebGL 2, the GPU refuses the shader, or the context was lost. */
export type Obstacle = 'none' | 'compile' | 'lost';

export class CannotOpen extends Error {
	readonly why: Obstacle;
	/** What was wrong with which pass, where it is the shader that is refused. */
	readonly errors: CompileError[];

	constructor(why: Obstacle, errors: CompileError[] = []) {
		super(`the shader cannot be opened: ${why}`);
		this.why = why;
		this.errors = errors;
	}
}
