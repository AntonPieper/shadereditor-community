// The app's own engine (java/page, compiled by `npm run engine`) on a canvas. It decides everything about a shader:
// its passes and histories, what they read, when a frame is due, what is wrong with the code. Here is what it asks of
// a browser: a context (gl.ts), the pictures decoded, the clocks, and what a phone senses (senses.ts).
import type { Job, Picture, Size } from '../format/run.ts';
import { Gl } from './gl.ts';
import { byTime, THERE } from './places.ts';
import { Senses } from './senses.ts';
import type { Sound } from './sound.ts';

/** An engine of the app's (PageEngine.java). Sizes are in pixels, times in milliseconds. */
export interface AppEngine {
	show(plan: object, width: number, height: number): void;
	resize(width: number, height: number): void;
	/** The screen was turned. */
	turned(): void;
	/** The screen has a frame; whether the shader had one due, and drew it. */
	frame(): boolean;
	restart(): void;
	/** The page was hidden, and is not any more. */
	shown(): void;
	close(): void;
	/** `action` is Android's; three numbers for each finger: x and y from the top left, and its size. `places`: fingers.ts. */
	touch(action: number, fingers: Float32Array, places: Float64Array): void;
	/** A reading of the sensor that Android has by this number. */
	sensed(type: number, values: Float32Array, time: number): void;
	/** The accelerometer, on a phone that has nothing better. */
	felt(values: Float32Array, time: number, isGravity: boolean): void;
	night(isNight: boolean): void;
	battery(level: number, isCharging: boolean): void;
	/** The shader's own sound (sound.ts): let it be heard, draw the block from this sample on, and make a drawn one fit for ears. */
	setAudible(isAudible: boolean): void;
	drawSound(first: number): void;
	guardSound(isFirst: boolean, pairs: Float32Array): Float32Array;
	/** How many samples of the microphone a shader reads. */
	microphoneSamples(): number;
	/** The newest samples of the microphone, the newest last. */
	heard(samples: Float32Array): void;
}

/** The file that `npm run engine` writes. */
export interface AppModule {
	open(gl: Gl, page: object): AppEngine;
}

/** Why there is no running shader: the browser has no WebGL 2, the shader is refused, or the context was lost. */
export type Obstacle = 'none' | 'compile' | 'lost';

export class CannotOpen extends Error {
	readonly why: Obstacle;
	/** What is wrong, in the app's words: "Ink/main.frag:3: …". */
	readonly refusals: string[];

	constructor(why: Obstacle, refusals: string[] = []) {
		super(`the shader cannot be opened: ${why}`);
		this.why = why;
		this.refusals = refusals;
	}
}

export interface EngineOptions {
	size: Size;
	/** The clock of the frames, and the one on the wall. */
	now(): number;
	wallClock(): number;
	/** Whether the browser may be asked for sensors, the camera and the microphone; else the phone lies still. */
	isLive: boolean;
	/** Whether the motion of the phone may be read; the answer may come later. */
	allowed?: Promise<boolean>;
	/** The microphone could not be opened, refused or not there: the shader runs on silence, which the page says. */
	deaf?(): void;
	/** The shader listens to what the phone plays, which a page cannot: it hears the microphone instead. */
	standsIn?(): void;
	/** It reads how the phone moves, and nothing says how: it is drawn as a phone held still. */
	unmoved?(): void;
	/** What plays the shader's own sound, if it has one; it is closed with the engine. */
	speaker?: AudioContext;
	/** Whether that sound is heard now; null when it cannot be made here. */
	sounds?(isHeard: boolean | null): void;
	/** The last frame stays in the canvas. */
	keepsFrame?: boolean;
	/** The frames are timed; whether the shader is only tried yet. `takeBuild` then tells what was built (gl.ts). */
	isTried?(): boolean;
	/** Aborted when nobody wants the shader any more: what is not built yet is left, and `open` gives an engine to close. */
	over?: AbortSignal;
}

/** Android's action of fingers that move. */
const MOVE = 2;

export class Engine {
	private readonly canvas: HTMLCanvasElement;
	private readonly gl: WebGL2RenderingContext;
	private readonly names: Gl;
	private readonly senses: Senses;
	private readonly app: AppEngine;
	private readonly sound: Sound | null;
	/** What is wrong with the shader, in the app's words. */
	readonly refusals: string[];
	/** The moves that the next frame is told: a browser says those of each finger together, Android all in the order of their times. */
	private moves: { fingers: number[]; places: number[] } | null = null;
	private isResting = false;
	/** The size the surface is to have with the next frame. */
	private size: Size = [0, 0];
	/** Whether the GPU has built what was drawn first; null if nothing was. */
	private hasBuilt: (() => boolean) | null = null;

	private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, names: Gl, senses: Senses, app: AppEngine, sound: Sound | null, refusals: string[]) {
		this.canvas = canvas;
		this.gl = gl;
		this.names = names;
		this.senses = senses;
		this.app = app;
		this.sound = sound;
		this.refusals = refusals;
	}

	/** Open a shader on a canvas of its own, and draw its first frame. Throws CannotOpen. */
	static async open(canvas: HTMLCanvasElement, { plan, pictures }: Job, module: AppModule, options: EngineOptions): Promise<Engine> {
		const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: options.keepsFrame ?? false });
		if (!gl) {
			void options.speaker?.close();
			throw new CannotOpen('none');
		}
		const refusals: string[] = [];
		let hasBegun = false;
		let asked = Promise.withResolvers<void>();
		const names = new Gl(gl, options.isTried);
		const senses = new Senses(gl, names, options);
		let sound: Sound | null = null;
		let engine: Engine | null = null;
		try {
			if (plan.sound && options.speaker) sound = await openSound(options.speaker, isHeard => options.sounds?.(isHeard));
			const decoded = await Promise.all(pictures.map(picture => decode(gl, picture)));
			const app = module.open(names, Object.assign(senses.asked(), {
				now: options.now,
				wallClock: options.wallClock,
				screenTurn: () => (screen.orientation?.angle ?? 0) / 90,
				ask: () => asked.resolve(),
				begin: () => { hasBegun = true; },
				openSound: () => sound,
				sounds(has: boolean) {
					if (!plan.sound || has) return;
					sound?.close();
					options.sounds?.(null);
				},
				refuse(file: string | null, line: number, message: string) {
					refusals.push(`${file === null ? '' : `${file}:${line ? `${line}:` : ''} `}${message}`);
				},
			}));
			senses.engine = app;
			if (sound) sound.engine = app;
			engine = new Engine(canvas, gl, names, senses, app, sound, refusals);
			const [width, height] = options.size;
			engine.resize(options.size);
			engine.fit();
			app.show({ ...plan, pictures: decoded }, width, height);
			// The engine prepares the pictures while nothing is drawn, and asks for a frame when it has them.
			while (!options.over?.aborted) {
				engine.frame();
				if (hasBegun || refusals.length || gl.isContextLost()) break;
				await asked.promise;
				await new Promise(painted => setTimeout(painted, 1));
				asked = Promise.withResolvers<void>();
			}
		} catch (thrown) {
			const isLost = gl.isContextLost();
			if (engine) engine.close();
			else {
				sound?.close();
				letGo(gl);
			}
			throw isLost ? new CannotOpen('lost') : thrown;
		}
		if (gl.isContextLost() || refusals.length) {
			const why = gl.isContextLost() ? 'lost' : 'compile';
			engine.close();
			throw new CannotOpen(why, refusals);
		}
		return engine;
	}

	/** Give the canvas its size, which empties it; whether it had another. */
	private fit(): boolean {
		const { canvas, size: [width, height] } = this;
		if (width === canvas.width && height === canvas.height) return false;
		canvas.width = width;
		canvas.height = height;
		return true;
	}

	/** Another size of the surface, from the next frame on: until then the canvas shows what it has. */
	resize(size: Size): void {
		this.size = size;
	}

	/** The screen was turned, which after half a turn has the size it had. */
	turn(): void {
		this.app.turned();
	}

	/** The screen has a frame; whether the shader drew one. */
	frame(): boolean {
		this.tellMoves();
		this.senses.update();
		this.sound?.update();
		if (this.fit()) this.app.resize(...this.size);
		return this.app.frame();
	}

	/** The context is lost, maybe before the browser has said so. */
	get isLost(): boolean {
		return this.gl.isContextLost();
	}

	/** It was opened and can be drawn no more, as when this GPU has no target of the new size. */
	get isRefused(): boolean {
		return this.refusals.length > 0;
	}

	restart(): void {
		this.app.restart();
	}

	/** Let the shader's own sound be heard, or not; the first time, or after the page was hidden, only a tap can. */
	setAudible(isAudible: boolean): void {
		this.sound?.setAudible(isAudible);
	}

	touch(action: number, fingers: number[], places: number[]): void {
		if (action === MOVE && places[1] === THERE) {
			this.moves = { fingers, places: [...this.moves?.places ?? [], ...places] };
			return;
		}
		this.tellMoves();
		this.tell(action, fingers, places);
	}

	private tellMoves(): void {
		const { moves } = this;
		if (!moves) return;
		this.moves = null;
		this.tell(MOVE, moves.fingers, byTime(moves.places));
	}

	private tell(action: number, fingers: number[], places: number[]): void {
		this.app.touch(action, new Float32Array(fingers), new Float64Array(places));
	}

	/** The page is hidden, or shown again. */
	rest(): void {
		this.isResting = true;
		this.setAudible(false);
		this.senses.rest();
	}

	resume(): void {
		if (this.isResting) {
			this.isResting = false;
			this.tellMoves();
			this.app.shown();
		}
		this.senses.resume();
	}

	/** Says when the GPU is through with everything it has been given until now. */
	fence(): () => boolean {
		const { gl } = this;
		return this.signals(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
	}

	/**
	 * If programs were drawn for the first time since the last call: says when the GPU has built them.
	 */
	takeBuild(): (() => boolean) | null {
		const sync = this.names.takeBuilding();
		if (!sync) return null;
		this.hasBuilt = this.signals(sync);
		return this.hasBuilt;
	}

	/** Whether a fence has signalled. */
	private signals(sync: WebGLSync | null): () => boolean {
		const { gl } = this;
		gl.flush();
		return () => {
			if (sync && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
				gl.deleteSync(sync);
				sync = null;
			}
			return !sync;
		};
	}

	/** What the canvas shows, as RGBA, 8 bits each, the bottom row first. Waits for the GPU. */
	read(): Uint8Array {
		const { gl, canvas: { width, height } } = this;
		const pixels = new Uint8Array(width * height * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		if (!pixels[3]) throw new Error('the context is lost');   // the canvas has no alpha: a picture that was read is opaque
		return pixels;
	}

	/**
	 * Let go of everything. The canvas is of no more use. `isStuck`: the GPU may be long at a frame. To end a context
	 * holds the page up until its frames are done and its programs are built, so that waits for them.
	 */
	close(isStuck = false): void {
		const { gl } = this;
		this.app.close();
		this.sound?.close();
		this.senses.close();
		this.takeBuild();
		if (!isStuck && this.hasBuilt?.() !== false) {
			letGo(gl);
			return;
		}
		const isDone = this.fence();
		const timer = setInterval(() => {
			if (!isDone() && !gl.isContextLost()) return;
			clearInterval(timer);
			letGo(gl);
		}, 500);
	}
}

/** What plays the shader's own sound; null when it did not load or cannot play, which stops no picture. */
async function openSound(speaker: AudioContext, tell: (isHeard: boolean | null) => void): Promise<Sound | null> {
	try {
		const { Sound } = await import('./sound.ts');
		return await Sound.open(speaker, tell);
	} catch {
		void speaker.close();
		tell(null);
		return null;
	}
}

/** Free a context now: a browser keeps only so many, and waits for its garbage collector otherwise. */
export function letGo(gl: WebGL2RenderingContext): void {
	if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * A picture as PlanFile.java reads it: each pixel's bytes, red first, the top row first. Width 0 is for none. A text
 * and an OpenEXR file have a width of -1 and in place of pixels their bytes, one to a number: the app's engine reads them itself.
 */
interface Decoded {
	path: string;
	width: number;
	height: number;
	pixels: Int32Array;
}

/**
 * The numbers in the file, untouched by its colour profile or its alpha: only through a texture does a browser give
 * them. It turns a photograph upright by itself, so the app, which gets no file to look into, does not.
 */
async function decode(gl: WebGL2RenderingContext, { path, mime, b64 }: Picture): Promise<Decoded> {
	const bytes = Uint8Array.from(atob(b64), char => char.charCodeAt(0));
	if (mime === 'text/plain' || mime === 'image/x-exr') return { path, width: -1, height: -1, pixels: Int32Array.from(bytes) };
	const file = new Blob([bytes], { type: mime });
	const bitmap = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => null);
	if (!bitmap) return { path, width: 0, height: 0, pixels: new Int32Array() };
	const { width, height } = bitmap;
	const texture = gl.createTexture();
	const framebuffer = gl.createFramebuffer();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
	const pixels = new Int32Array(width * height);
	gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.bindTexture(gl.TEXTURE_2D, null);
	gl.deleteFramebuffer(framebuffer);
	gl.deleteTexture(texture);
	bitmap.close();
	return { path, width, height, pixels };
}
