// Runs one shader at a time on a stage (an element that shows its picture), at the size this GPU can draw
// (quality.ts). At most two frames wait for the GPU at any time, so a slow shader slows itself and not the page;
// a frame that is not done after two seconds ends it. The time the card takes to build programs does not count.
import type { Job, Size } from '../format/run.ts';
import { CannotOpen, Engine, type AppModule, type Obstacle } from './engine.ts';
import { Fingers } from './fingers.ts';
import { Quality } from './quality.ts';

/** At most this many pixels to a CSS pixel, on each side. */
const DENSITY = 2;
/** Frames the GPU may have waiting. */
const AHEAD = 2;
/** How long one frame may take, in ms. */
const GIVE_UP = 2000;
/** How often it is looked whether the screen has frames at all, in ms. */
const LOOK = 500;
/** How long a lost context may take to say so after its calls began to fail, in ms; Chrome needs one task. */
const TOLD = 100;

/**
 * Why a shader ended by itself; `size`: it ran, and cannot be drawn at another size. `refused`: the browser gives
 * no context for now, which after one that was lost it may do to the whole site.
 */
export type Ending = Obstacle | 'refused' | 'heavy' | 'size';

/** Kept once the site had a context: from then on a browser that gives none has WebGL 2 and refuses it. */
const HAD = 'webgl2';

function keepHad(): void {
	try {
		localStorage.setItem(HAD, '');
	} catch {
		// then only what the browser says tells
	}
}

/** Whether a browser that gave no context, and said this, refuses one it could give. */
function isRefusal(said: string): boolean {
	try {
		if (localStorage.getItem(HAD) !== null) return true;
	} catch {
		// nothing was kept
	}
	return /context loss/i.test(said);   // Chrome: "Web page caused context loss and was blocked"
}

export interface StartOptions {
	/** The app's engine, as `npm run engine` wrote it. */
	module: AppModule;
	/** It reads a finger. */
	touch: boolean;
	/** Whether the browser lets the motion of the phone be read; the answer may come after the shader runs. */
	allowed?: Promise<boolean>;
	deaf?(): void;
	standsIn?(): void;
	unmoved?(): void;
	/** Made in the tap that led here, for a shader with a sound of its own; the player closes it. */
	speaker?: AudioContext;
	/** Whether that sound is heard now; null when it cannot be made here. */
	sounds?(isHeard: boolean | null): void;
	/** The shader is built; its largest size is still to be found. */
	built(): void;
	ended(why: Ending): void;
}

let running: Run | null = null;

/** Run a shader on a stage; what ran before is ended. */
export async function start(stage: HTMLElement, job: Job, options: StartOptions): Promise<void> {
	stop();
	const run = new Run(stage, why => {
		if (running !== run) return;
		stop();
		options.ended(why);
	});
	running = run;
	await run.open(job, options);
}

/** Let the shader's own sound be heard, or not: from a tap. */
export function setAudible(isAudible: boolean): void {
	running?.setAudible(isAudible);
}

/** End what runs, if anything does; its picture is what is left. */
export function stop(): void {
	const run = running;
	running = null;
	run?.close();
}

/** Resolves once the screen shows the page as it is now. */
function painted(): Promise<void> {
	return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
}

/** One shader on its stage, from Run to the end. */
class Run {
	private readonly stage: HTMLElement;
	/** It has ended by itself. */
	private readonly end: (why: Ending) => void;
	private readonly canvas = document.createElement('canvas');
	private readonly quality = new Quality();
	/** Aborted when it is over, whoever ended it. */
	private readonly over = new AbortController();
	private engine: Engine | null = null;
	/** The frames the GPU has not finished, and for how long each has waited, in ms. */
	private waiting: { isDone: () => boolean; waited: number; isBuilt: (() => boolean) | null }[] = [];
	private request = 0;
	/** When the screen had its last frame. */
	private last = -1;
	/** For so long the page was hidden, which is no time for the shader. */
	private hidden = 0;
	private wasHidden = false;
	/** The screen's last frame when it was looked last, and how often in a row there was no other while the GPU drew. */
	private seen = -1;
	private stalled = 0;
	private isHeavy = false;

	constructor(stage: HTMLElement, end: (why: Ending) => void) {
		this.stage = stage;
		this.end = why => {
			// Whatever was noticed first of a context that is gone: the browser stopped the shader.
			if (this.engine?.isLost) why = 'lost';
			this.isHeavy = why === 'heavy';
			end(why);
		};
	}

	/** Open the shader and try how large it can be; the stage says when it is `running`. */
	async open(job: Job, { module, touch, built, allowed, deaf, standsIn, unmoved, speaker, sounds }: StartOptions): Promise<void> {
		const { canvas, stage, over: { signal } } = this;
		stage.dataset.state = 'starting';
		canvas.setAttribute('aria-hidden', 'true');
		canvas.addEventListener('webglcontextlost', () => this.end('lost'), { signal });
		let said = '';
		canvas.addEventListener('webglcontextcreationerror', event => { said = (event as WebGLContextEvent).statusMessage; }, { signal });
		stage.append(canvas);
		// Building holds the page up, for seconds with a heavy shader: the browser first shows that it has begun.
		await painted();
		if (signal.aborted) {
			void speaker?.close();
			return;
		}
		let engine: Engine;
		try {
			engine = await Engine.open(canvas, job, module, {
				size: this.size(),
				now: () => this.last - this.hidden,
				wallClock: () => Date.now(),
				isLive: true,
				allowed,
				deaf,
				standsIn,
				unmoved,
				speaker,
				sounds: isHeard => { if (!signal.aborted) sounds?.(isHeard); },
				isTried: () => this.quality.isTried,
				over: signal,
			});
		} catch (thrown) {
			const why = thrown instanceof CannotOpen ? thrown.why : 'none';
			// Without a `CannotOpen` it is not known whether there was a context.
			if (thrown instanceof CannotOpen && why !== 'none') keepHad();
			this.end(thrown instanceof CannotOpen && why === 'none' && isRefusal(said) ? 'refused' : why);
			return;
		}
		keepHad();
		if (signal.aborted) {   // it was stopped meanwhile
			engine.close();
			return;
		}
		this.engine = engine;
		built();
		if (touch) new Fingers(canvas, engine);
		const observer = new ResizeObserver(() => engine.resize(this.size()));
		observer.observe(stage);
		signal.addEventListener('abort', () => observer.disconnect());
		screen.orientation?.addEventListener('change', () => engine.turn(), { signal });
		const timer = setInterval(() => this.look(), LOOK);
		signal.addEventListener('abort', () => clearInterval(timer));
		document.addEventListener('visibilitychange', () => this.followVisibility(engine), { signal });
		// It may have been hidden, or shown, while it was opened.
		this.followVisibility(engine);
	}

	close(): void {
		this.over.abort();
		cancelAnimationFrame(this.request);
		this.canvas.remove();
		this.engine?.close(this.isHeavy || this.stalled > 0);
		this.stage.dataset.state = 'still';
	}

	setAudible(isAudible: boolean): void {
		this.engine?.setAudible(isAudible);
	}

	/** The size of the surface, in pixels. */
	private size(): Size {
		const scale = Math.sqrt(this.quality.share) * Math.min(DENSITY, devicePixelRatio || 1);
		const { clientWidth, clientHeight } = this.stage;
		return [Math.max(1, Math.round(clientWidth * scale)), Math.max(1, Math.round(clientHeight * scale))];
	}

	private requestFrame(engine: Engine): void {
		this.request = requestAnimationFrame(now => this.tick(engine, now));
	}

	private followVisibility(engine: Engine): void {
		cancelAnimationFrame(this.request);
		if (document.hidden) {
			this.wasHidden = true;
			engine.rest();
		} else {
			engine.resume();
			this.requestFrame(engine);
		}
	}

	/** The time the page was hidden did not pass for the shader. */
	private skipHiddenTime(now: number): void {
		this.wasHidden = false;
		this.hidden += now - this.last;
		this.last = now;
	}

	/**
	 * Whether the programs of the newest frame are built. Until then nothing else is drawn or judged; the two seconds
	 * of the frames that wait begin when they are.
	 */
	private hasBuilt(engine: Engine): boolean {
		const newest = this.waiting.at(-1);
		if (!newest?.isBuilt) return true;
		if (!newest.isBuilt()) return false;
		newest.isBuilt = null;
		for (const frame of this.waiting) frame.waited = 0;
		// What was tried while nothing was there to draw with says nothing: the trial sees it as it starts.
		if (this.quality.isTried) engine.restart();
		return true;
	}

	/** A GPU that hangs at a frame may leave the screen without any, and `tick` is not called: a timer still is. */
	private look(): void {
		const [oldest] = this.waiting;
		const isBuilding = this.waiting.at(-1)?.isBuilt?.() === false;
		const isStalled = this.last === this.seen && !document.hidden && !isBuilding && oldest?.isDone() === false;
		this.seen = this.last;
		this.stalled = isStalled ? this.stalled + 1 : 0;
		if (this.stalled * LOOK >= GIVE_UP) this.end('heavy');
	}

	/** The screen has a frame. */
	private tick(engine: Engine, now: number): void {
		this.requestFrame(engine);
		if (this.wasHidden) this.skipHiddenTime(now);
		// A longer pause is one of the page, which the browser may hold up; a GPU that hangs is seen by `look`.
		const passed = Math.min(now - this.last, LOOK);
		for (const frame of this.waiting) frame.waited += passed;
		if (!this.hasBuilt(engine)) {
			this.last = now;
			return;
		}
		while (this.waiting[0]?.isDone()) this.waiting.shift();
		const [oldest] = this.waiting;
		const isBehind = this.waiting.length >= AHEAD;
		if (now > this.last) this.quality.countTick(isBehind);
		this.last = now;
		if (oldest && oldest.waited > GIVE_UP) {
			this.end('heavy');
			return;
		}
		if (isBehind) return;
		switch (this.quality.judge()) {
			case 'heavy':
				this.end('heavy');
				return;
			case 'resize':
				engine.resize(this.size());
				break;
			case 'begin':
				engine.resize(this.size());
				engine.restart();
				engine.setAudible(true);
				this.stage.dataset.state = 'running';
				break;
			case 'same':
		}
		// A shader that rests, or draws seldom, has nothing for the GPU now; it keeps up.
		const drew = engine.frame();
		if (engine.isRefused) {
			// A context that is just being lost refuses a size too: `end` sees which it was, once that is known.
			cancelAnimationFrame(this.request);
			setTimeout(() => this.end('size'), TOLD);
			return;
		}
		const isBuilt = engine.takeBuild();
		if (drew || isBuilt) this.waiting.push({ isDone: engine.fence(), waited: 0, isBuilt });
		this.quality.countDrawn();
	}
}
