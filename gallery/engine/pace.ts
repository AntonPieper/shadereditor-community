// When a pass that names its own `fps` is due. As the app's Pace: up to a quarter of a frame early,
// so that 25 a second are 25 on average, whatever the screen's rate is.

/** Two times this close are the same one, in seconds. */
const SAME = 1e-3;

export class Pace {
	/** Draws a second; 0 for every frame. */
	private readonly fps: number;
	/** How much before its time it may be drawn, in seconds. */
	private readonly early: number;
	/** When it is to be drawn next; null before it was drawn. */
	private next: number | null = null;

	/** `rate`: the frames a second there are. */
	constructor(fps: number, rate: number) {
		this.fps = fps;
		this.early = 0.25 / rate;
	}

	restart(): void {
		this.next = null;
	}

	/** Whether it is to be drawn in the frame at `time`; if so, it counts as drawn. */
	isDue(time: number): boolean {
		if (!this.fps) return true;
		const due = this.next ?? time;
		if (time < due - this.early) return false;
		const late = time - due;
		const period = 1 / this.fps;
		// Where it is in time, or has missed a whole turn, it counts on from now.
		const from = Math.abs(late) < SAME || late >= period ? time : due;
		this.next = from + period;
		return true;
	}
}
