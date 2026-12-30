// Plays blocks of a shader's own sound, on the browser's thread for audio (sound.ts sends them). It fades in and out over
// about 10 ms, and where a block is missing it goes to silence from the last pair, so nothing clicks; as the app's
// SoundPlayer does.

/** What this thread has, and no declaration of TypeScript's knows. */
declare const currentTime: number;
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
	readonly port: MessagePort;
}

/** Pairs of a block. */
const BLOCK = 256;
const FADE = 2 * BLOCK;

/** A block that follows the one before, that it is to sound or not, or that everything before is void, for the how manieth time. */
export type Order = { pairs: Float32Array; first: number } | { isOn: boolean } | { restarts: number };

/** The sample that is next at a time of the context, or -1 for none; how many gaps there were; whether it has faded out. */
export interface Told {
	next: number;
	at: number;
	gaps: number;
	restarts: number;
	isSilent: boolean;
}

class Speaker extends AudioWorkletProcessor {
	private queue: { pairs: Float32Array; first: number }[] = [];
	/** The pair of the first in the queue that is next. */
	private at = 0;
	private isOn = false;
	private level = 0;
	/** The pair played last; and the one before a jump, which goes to silence, under what fades in. */
	private last: [number, number] = [0, 0];
	private from: [number, number] = [0, 0];
	private tail = 0;
	/** An empty queue after a jump is no gap. */
	private hasJumped = true;
	private gaps = 0;
	private restarts = 0;
	private turns = 0;

	constructor() {
		super();
		this.port.onmessage = ({ data }: MessageEvent<Order>) => {
			if ('restarts' in data) {
				this.restarts = data.restarts;
				this.jump();
			} else if ('isOn' in data) this.isOn = data.isOn;
			else this.queue.push(data);
		};
	}

	/** From here to silence, and what comes next fades in. */
	private jump(): void {
		if (this.level > 0) {
			this.tail = BLOCK;
			this.from = this.last;
		}
		this.level = 0;
		this.queue = [];
		this.at = 0;
		this.hasJumped = true;
	}

	process(_inputs: Float32Array[][], [output]: Float32Array[][]): boolean {
		const [left, right = left] = output ?? [];
		if (!left || !right) return true;
		for (let i = 0; i < left.length; i++) {
			let pair: [number, number] = [0, 0];
			const [now] = this.queue;
			if (now && (this.isOn || this.level > 0)) {
				this.hasJumped = false;
				this.level = Math.max(0, Math.min(1, this.level + (this.isOn ? 1 : -1) / FADE));
				this.last = pair = [(now.pairs[2 * this.at] ?? 0) * this.level, (now.pairs[2 * this.at + 1] ?? 0) * this.level];
				if (++this.at === BLOCK) {
					this.queue.shift();
					this.at = 0;
				}
			} else if (this.level > 0 || this.queue.length) {
				if (this.isOn && !this.hasJumped) this.gaps++;
				this.jump();
			}
			if (this.tail > 0) this.tail--;
			left[i] = pair[0] + this.from[0] * this.tail / BLOCK;
			right[i] = pair[1] + this.from[1] * this.tail / BLOCK;
		}
		// Every other time, which is once a block: that is the clock by which more is made.
		if (++this.turns % 2 === 0) {
			const [now] = this.queue;
			this.port.postMessage({
				next: now ? now.first + this.at : -1,
				at: currentTime + left.length / sampleRate,
				gaps: this.gaps,
				restarts: this.restarts,
				isSilent: !this.isOn && this.level === 0 && this.tail === 0,
			} satisfies Told);
		}
		return true;
	}
}

registerProcessor('speaker', Speaker);
