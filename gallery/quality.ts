// How many pixels a shader gets. Nobody knows beforehand what a stranger's shader costs here, so it is tried at a
// sixteenth of the pixels, then at twice as many, as long as the GPU keeps up; it then begins at the largest size
// that did. If it falls behind later it gets half the pixels, and at the smallest size it is too heavy.
// The trial can be wrong: the first frames at a size may be the dearest, or the phone was busy. So while it runs
// without a miss the next size is tried again. After each time that went wrong it waits much longer, so that no
// picture swings to and fro.

/** Shares of the stage's pixels. */
const LEVELS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1];
/** Frames of a size that is tried which count, and how many of the screen's it may miss in them. */
const COUNTED = 4;
const PATIENCE = 1;
/** The first frames at a size, in which a miss does not count: a new size costs once. */
const WARM = 2;
/**
 * The same once it runs, before a miss counts: a shader with a world draws all of it anew at another size, which was
 * five dear frames where it was measured, as many at each size. The trial does not wait for them: it would begin later.
 */
const SETTLE = 8;
/** Frames of the screen after which a running shader is judged again. */
const WINDOW = 30;
/** So many windows pass after a size was too large before a larger one is tried: 8 seconds at 60 frames a second. */
const PAUSE = 16;
/** How many times longer it is each further time: a minute, nine minutes. */
const LONGER = 8;
/** So many windows in a row with hardly a frame, at the smallest size, are too heavy: the first of a world may be so. */
const HOPELESS = 6;

/** What comes of it: nothing, another share, the end of the trial, or that no share is small enough. */
export type Verdict = 'same' | 'resize' | 'begin' | 'heavy';

export class Quality {
	private level = 0;
	private isTrial = true;
	/** It runs, and a larger size is being tried. */
	private isTrying = false;
	/** Windows until a larger size may be tried, and how many there will be after the next that is too large. */
	private pause = 0;
	private nextPause = PAUSE;
	/** Windows in a row with hardly a frame. */
	private crawled = 0;

	/** The shader has not begun: it starts anew when it does. */
	get isTried(): boolean {
		return this.isTrial;
	}
	/** Since it was last judged, and settled: the screen's frames, and those in which the GPU was behind. */
	private ticks = 0;
	private missed = 0;
	/** The shader's frames at this size. */
	private drawn = 0;

	/** The share of the pixels, 0..1. */
	get share(): number {
		return LEVELS[this.level] ?? 1;
	}

	private get warm(): number {
		return this.isTrial ? WARM : SETTLE;
	}

	/** The screen had a frame; `isBehind`: the GPU was not through with the ones before. */
	countTick(isBehind: boolean): void {
		if (this.drawn <= this.warm) return;
		this.ticks++;
		if (isBehind) this.missed++;
	}

	countDrawn(): void {
		this.drawn++;
	}

	/** Ask before every frame that is drawn. */
	judge(): Verdict {
		const isTested = this.isTrial || this.isTrying;
		if (isTested ? this.drawn < this.warm + COUNTED && this.missed <= PATIENCE : this.ticks < WINDOW) return 'same';
		const verdict = isTested ? this.judgeTrial() : this.judgeRunning();
		this.ticks = this.missed = 0;
		if (verdict !== 'same') this.drawn = 0;
		return verdict;
	}

	private judgeTrial(): Verdict {
		const keepsUp = this.missed <= PATIENCE;
		if (keepsUp && this.level < LEVELS.length - 1) {
			this.level++;
			return 'resize';
		}
		const isSmaller = !keepsUp && this.shrink();
		const verdict = this.isTrial ? 'begin' : isSmaller ? 'resize' : 'same';
		this.isTrial = this.isTrying = false;
		return verdict;
	}

	private judgeRunning(): Verdict {
		if (this.missed > WINDOW / 2 && this.shrink()) return 'resize';
		this.crawled = this.missed > WINDOW * 0.9 ? this.crawled + 1 : 0;
		if (this.crawled === HOPELESS) return 'heavy';
		if (this.pause > 0) this.pause--;
		else if (this.missed <= PATIENCE && this.level < LEVELS.length - 1) {
			this.level++;
			this.isTrying = true;
			return 'resize';
		}
		return 'same';
	}

	/** This size is too large; whether there is a smaller one. */
	private shrink(): boolean {
		if (this.level === 0) return false;
		this.level--;
		// What falls further within the pause does so for the same reason, which counts once.
		if (this.pause === 0) {
			this.pause = this.nextPause;
			this.nextPause *= LONGER;
		}
		return true;
	}
}
