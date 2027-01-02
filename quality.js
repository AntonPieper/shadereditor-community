// How many pixels a shader gets. Nobody knows beforehand what a stranger's shader costs here, so it is tried at a
// sixteenth of the pixels, then at twice as many, as long as the GPU keeps up; it then begins at the largest size
// that did. If it falls behind later it gets half the pixels. Whether it is too heavy says
// player.ts, by how long a single frame takes.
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
/** So long after a size was too large no larger one is tried, in ms. */
const PAUSE = 8000;
/** How many times longer it is each further time: a minute, nine minutes. */
const LONGER = 8;
export class Quality {
    level = 0;
    isTrial = true;
    /** It runs, and a larger size is being tried. */
    isTrying = false;
    /** For so many ms no larger size is tried, and how many there will be after the next that is too large. */
    pause = 0;
    nextPause = PAUSE;
    /** The shader has not begun: it starts anew when it does. */
    get isTried() {
        return this.isTrial;
    }
    /** Since it was last judged, and settled: the screen's frames, and those in which the GPU was behind. */
    ticks = 0;
    missed = 0;
    /** The shader's frames at this size. */
    drawn = 0;
    /** The share of the pixels, 0..1. */
    get share() {
        return LEVELS[this.level] ?? 1;
    }
    get warm() {
        return this.isTrial ? WARM : SETTLE;
    }
    /** The screen had a frame; `isBehind`: the GPU was not through with the ones before; `passed`: ms since the last. */
    countTick(isBehind, passed) {
        this.pause = Math.max(0, this.pause - passed);
        if (this.drawn <= this.warm)
            return;
        this.ticks++;
        if (isBehind)
            this.missed++;
    }
    countDrawn() {
        this.drawn++;
    }
    /** Ask before every frame that is drawn. */
    judge() {
        const isTested = this.isTrial || this.isTrying;
        if (isTested ? this.drawn < this.warm + COUNTED && this.missed <= PATIENCE : this.ticks < WINDOW)
            return 'same';
        const verdict = isTested ? this.judgeTrial() : this.judgeRunning();
        this.ticks = this.missed = 0;
        if (verdict !== 'same')
            this.drawn = 0;
        return verdict;
    }
    judgeTrial() {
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
    judgeRunning() {
        if (this.missed > WINDOW / 2 && this.shrink())
            return 'resize';
        if (this.pause === 0 && this.missed <= PATIENCE && this.level < LEVELS.length - 1) {
            this.level++;
            this.isTrying = true;
            return 'resize';
        }
        return 'same';
    }
    /** This size is too large; whether there is a smaller one. */
    shrink() {
        if (this.level === 0)
            return false;
        this.level--;
        // What falls further within the pause does so for the same reason, which counts once.
        if (this.pause === 0) {
            this.pause = this.nextPause;
            this.nextPause *= LONGER;
        }
        return true;
    }
}
