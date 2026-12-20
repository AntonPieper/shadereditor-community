// Runs one shader at a time on a stage (an element that shows its picture), at the size this GPU can draw
// (quality.ts). At most two frames wait for the GPU at any time, so a slow shader slows itself and not the page;
// a frame that is not done after two seconds ends it.
import type { Job, Size } from '../format/run.ts';
import { CannotOpen, type Clock, type GivenFrame, type Obstacle, type OpenEngine, type OpenShader } from './engine/engine.ts';
import { open } from './engine/shader.ts';
import { Fingers } from './fingers.ts';
import { Quality } from './quality.ts';

const openShader: OpenEngine = open;

/** Frames a second the screen is taken to have. */
const RATE = 60;
/** At most this many pixels to a CSS pixel, on each side. */
const DENSITY = 2;
/** Frames the GPU may have waiting. */
const AHEAD = 2;
/** How long one frame may take, in ms. */
const GIVE_UP = 2000;

/** Why a shader ended by itself. */
export type Ending = Obstacle | 'heavy';

export interface StartOptions {
	/** It reads a finger. */
	touch: boolean;
	ended(why: Ending): void;
}

let running: Run | null = null;

/** Run a shader on a stage; what ran before is ended. */
export async function start(stage: HTMLElement, job: Job, { touch, ended }: StartOptions): Promise<void> {
	stop();
	const run = new Run(stage, why => {
		if (running !== run) return;
		stop();
		ended(why);
	});
	running = run;
	await run.open(job, touch);
}

/** End what runs, if anything does; its picture is what is left. */
export function stop(): void {
	const run = running;
	running = null;
	run?.close();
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
	private shader: OpenShader | null = null;
	private fingers: Fingers | null = null;
	/** The frames the GPU has not finished, and when each was given to it. */
	private waiting: { frame: GivenFrame; since: number }[] = [];
	private request = 0;
	/** When the shader's time was 0; null until its first frame. */
	private began: number | null = null;
	/** When the screen had its last frame. */
	private last = -1;
	private wasHidden = false;

	constructor(stage: HTMLElement, end: (why: Ending) => void) {
		this.stage = stage;
		this.end = end;
	}

	/** Open the shader and try how large it can be; the stage says when it is `running`. */
	async open(job: Job, touch: boolean): Promise<void> {
		const { canvas, stage, over: { signal } } = this;
		stage.dataset.state = 'starting';
		canvas.setAttribute('aria-hidden', 'true');
		canvas.addEventListener('webglcontextlost', () => this.end('lost'), { signal });
		stage.append(canvas);
		let shader: OpenShader;
		try {
			shader = await openShader(canvas, job, this.size(), RATE);
		} catch (thrown) {
			this.end(thrown instanceof CannotOpen ? thrown.why : 'none');
			return;
		}
		if (signal.aborted) {   // it was stopped meanwhile
			shader.close();
			return;
		}
		this.shader = shader;
		if (touch) this.fingers = new Fingers(canvas);
		const observer = new ResizeObserver(() => shader.resize(this.size()));
		observer.observe(stage);
		signal.addEventListener('abort', () => observer.disconnect());
		document.addEventListener('visibilitychange', () => this.followVisibility(shader), { signal });
		this.requestFrame(shader);
	}

	close(): void {
		this.over.abort();
		cancelAnimationFrame(this.request);
		this.canvas.remove();
		this.shader?.close();
		this.stage.dataset.state = 'still';
	}

	/** The size of the surface, in pixels. */
	private size(): Size {
		const scale = Math.sqrt(this.quality.share) * Math.min(DENSITY, devicePixelRatio || 1);
		const { clientWidth, clientHeight } = this.stage;
		return [Math.max(1, Math.round(clientWidth * scale)), Math.max(1, Math.round(clientHeight * scale))];
	}

	private requestFrame(shader: OpenShader): void {
		this.request = requestAnimationFrame(now => this.tick(shader, now));
	}

	private followVisibility(shader: OpenShader): void {
		cancelAnimationFrame(this.request);
		if (document.hidden) this.wasHidden = true;
		else this.requestFrame(shader);
	}

	/** The time the page was hidden did not pass for the shader. */
	private skipHiddenTime(now: number): void {
		this.wasHidden = false;
		if (this.began !== null) this.began += now - this.last;
		for (const frame of this.waiting) frame.since = now;
		this.last = now;
	}

	/** The screen has a frame. */
	private tick(shader: OpenShader, now: number): void {
		this.requestFrame(shader);
		if (this.wasHidden) this.skipHiddenTime(now);
		while (this.waiting[0]?.frame.isDone()) this.waiting.shift();
		const [oldest] = this.waiting;
		const isBehind = this.waiting.length >= AHEAD;
		if (now > this.last) this.quality.countTick(isBehind);
		this.last = now;
		if (oldest && isBehind) {
			if (now - oldest.since > GIVE_UP) this.end('heavy');
			return;
		}
		switch (this.quality.judge()) {
			case 'heavy':
				this.end('heavy');
				return;
			case 'resize':
				shader.resize(this.size());
				break;
			case 'begin':
				shader.resize(this.size());
				shader.restart();
				this.began = null;
				this.stage.dataset.state = 'running';
				break;
			case 'same':
		}
		this.draw(shader, now);
	}

	private draw(shader: OpenShader, now: number): void {
		this.began ??= now;
		const frame = shader.draw({
			time: (now - this.began) / 1000,
			fingers: this.fingers?.down ?? [],
			lastFinger: this.fingers?.last ?? null,
			clock: clockOf(new Date()),
		});
		this.fingers?.forgetLifted();
		this.waiting.push({ frame, since: now });
		this.quality.countDrawn();
	}
}

const clockOf = (date: Date): Clock => ({
	year: date.getFullYear(),
	month: date.getMonth(),
	day: date.getDate(),
	seconds: date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds() + date.getMilliseconds() / 1000,
});
