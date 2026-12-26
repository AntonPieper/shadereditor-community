// How many pixels a shader gets. Nobody knows beforehand what a stranger's shader costs here, so it is tried at a
// sixteenth of the pixels, then at twice as many, as long as the GPU keeps up; it then begins at the largest size
// that did. If it falls behind later it gets half the pixels, and at the smallest size it is too heavy.
/** Shares of the stage's pixels. */
const LEVELS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1];
/** Frames a size is tried for, and how many of the screen's it may miss. */
const TRIAL = 6;
const PATIENCE = 1;
/** The first frames at a size, in which a miss does not count: a new size costs once. */
const WARM = 2;
/** Frames of the screen after which a running shader is judged again. */
const WINDOW = 30;
export class Quality {
    level = 0;
    isTrial = true;
    /** Since it was last judged: the screen's frames, those in which the GPU was behind, and the shader's. */
    ticks = 0;
    missed = 0;
    drawn = 0;
    /** The share of the pixels, 0..1. */
    get share() {
        return LEVELS[this.level] ?? 1;
    }
    /** The screen had a frame; `isBehind`: the GPU was not through with the ones before. */
    countTick(isBehind) {
        this.ticks++;
        if (isBehind && this.drawn > WARM)
            this.missed++;
    }
    countDrawn() {
        this.drawn++;
    }
    /** Ask before every frame that is drawn. */
    judge() {
        if (this.isTrial ? this.drawn < TRIAL : this.ticks < WINDOW)
            return 'same';
        const verdict = this.isTrial ? this.judgeTrial() : this.judgeRunning();
        this.ticks = this.missed = this.drawn = 0;
        return verdict;
    }
    judgeTrial() {
        const keepsUp = this.missed <= PATIENCE;
        if (keepsUp && this.level < LEVELS.length - 1) {
            this.level++;
            return 'resize';
        }
        if (!keepsUp && this.level > 0)
            this.level--;
        this.isTrial = false;
        return 'begin';
    }
    judgeRunning() {
        if (this.missed > WINDOW / 2 && this.level > 0) {
            this.level--;
            return 'resize';
        }
        return this.missed > WINDOW * 0.9 ? 'heavy' : 'same';
    }
}
