// Plays blocks of a shader's own sound, on the browser's thread for audio (sound.ts sends them). It fades in and out over
// about 10 ms, and where a block is missing it goes to silence from the last pair, so nothing clicks; as the app's
// SoundPlayer does.
/** Pairs of a block. */
const BLOCK = 256;
const FADE = 2 * BLOCK;
class Speaker extends AudioWorkletProcessor {
    queue = [];
    /** The pair of the first in the queue that is next. */
    at = 0;
    isOn = false;
    level = 0;
    /** The pair played last; and the one before a jump, which goes to silence, under what fades in. */
    last = [0, 0];
    from = [0, 0];
    tail = 0;
    /** An empty queue after a jump is no gap. */
    hasJumped = true;
    gaps = 0;
    restarts = 0;
    turns = 0;
    constructor() {
        super();
        this.port.onmessage = ({ data }) => {
            if ('restarts' in data) {
                this.restarts = data.restarts;
                this.jump();
            }
            else if ('isOn' in data)
                this.isOn = data.isOn;
            else
                this.queue.push(data);
        };
    }
    /** From here to silence, and what comes next fades in. */
    jump() {
        if (this.level > 0) {
            this.tail = BLOCK;
            this.from = this.last;
        }
        this.level = 0;
        this.queue = [];
        this.at = 0;
        this.hasJumped = true;
    }
    process(_inputs, [output]) {
        const [left, right = left] = output ?? [];
        if (!left || !right)
            return true;
        for (let i = 0; i < left.length; i++) {
            let pair = [0, 0];
            const [now] = this.queue;
            if (now && (this.isOn || this.level > 0)) {
                this.hasJumped = false;
                this.level = Math.max(0, Math.min(1, this.level + (this.isOn ? 1 : -1) / FADE));
                this.last = pair = [(now.pairs[2 * this.at] ?? 0) * this.level, (now.pairs[2 * this.at + 1] ?? 0) * this.level];
                if (++this.at === BLOCK) {
                    this.queue.shift();
                    this.at = 0;
                }
            }
            else if (this.level > 0 || this.queue.length) {
                if (this.isOn && !this.hasJumped)
                    this.gaps++;
                this.jump();
            }
            if (this.tail > 0)
                this.tail--;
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
            });
        }
        return true;
    }
}
registerProcessor('speaker', Speaker);
export {};
