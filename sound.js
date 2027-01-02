// A shader's own sound. The app's engine draws it, in blocks of 256 samples (EngineSound.java), into a context of its
// own: here blocks are asked for as far ahead as is needed, read back without waiting for the GPU, kept for a picture
// that reads them, and sent to the browser's thread for audio (speaker.ts), which says how far it is: that is the clock.
import { letGo } from './engine.js';
import { Gl } from './gl.js';
const BLOCK = 256;
/** Bytes of a block as it is read back: four floats a pixel. */
const BYTES = BLOCK * 16;
/** Blocks that go into one buffer, and buffers the GPU may be behind with. */
const BATCH = 16;
/** To read one back costs the page's thread as much as to read several. */
const LEAST = 2;
const UNDER_WAY = 3;
/** For how many seconds it is made before it is due: heard, at first, more after a gap and at most; and unheard, for frames of the screen. */
const LEAD = 0.048;
const MORE_LEAD = 0.021;
const MOST_LEAD = 0.213;
const UNHEARD = 0.064;
/** Samples kept: more than are ever ahead and what a picture reads, together. */
const KEPT = 1 << 15;
/** The most samples ahead, for a sound that hears nothing. */
const FAR = 24_000;
/** The sound's Gl: what is read goes into a buffer, and once it is built nobody waits to hear of errors. */
class SoundGl extends Gl {
    context;
    buffer = null;
    offset = 0;
    constructor(context) {
        super(context);
        this.context = context;
    }
    /** Until the next call, blocks go into this one behind each other. */
    readInto(buffer) {
        this.buffer = buffer;
        this.offset = 0;
    }
    readPixels(x, y, width, height, format, type, to) {
        const { context, buffer } = this;
        if (!buffer)
            return super.readPixels(x, y, width, height, format, type, to);
        context.bindBuffer(context.PIXEL_PACK_BUFFER, buffer);
        context.readPixels(x, y, width, height, format, type, this.offset);
        context.bindBuffer(context.PIXEL_PACK_BUFFER, null);
        this.offset += BYTES;
    }
    /** Asking waits until the GPU's process has read all it was told. */
    getError() { return this.buffer ? 0 : super.getError(); }
}
export class Sound {
    /** Who draws; set before a shader is shown. */
    engine;
    speaker;
    node;
    context;
    names;
    tell;
    left = new Float32Array(KEPT);
    right = new Float32Array(KEPT);
    free = [];
    batches = [];
    /** The samples before these are drawn, are kept, and are sent. */
    drawn = 0;
    made = 0;
    sent = 0;
    /** The first that is kept. */
    begins = 0;
    /** The sample heard now, or shown while nothing is heard. */
    now = 0;
    /** Changes with it. */
    version = 0;
    lead;
    gaps = 0;
    /** How often the speaker was told to begin anew: what it says of before is void. */
    restarts = 0;
    isReady = false;
    isAhead = false;
    hasPast = false;
    /** The person's wish, the picture's, and whether it is played: only while the browser plays anything. */
    isAudible = false;
    isRead = false;
    isPlaying = false;
    hasPlayed = false;
    /** It was told to rest: until it does, nothing is played. */
    isSuspending = false;
    isClosed = false;
    /** What is told: the sample at a time of the speaker's. */
    told = null;
    constructor(speaker, tell) {
        this.speaker = speaker;
        this.tell = tell;
        // The browser takes as much at once as its latency.
        this.lead = LEAD + speaker.baseLatency;
        this.node = new AudioWorkletNode(speaker, 'speaker', { numberOfInputs: 0, outputChannelCount: [2] });
        this.node.connect(speaker.destination);
        this.node.port.onmessage = ({ data }) => this.hear(data);
        speaker.onstatechange = () => this.follow();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        this.context = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
        this.names = this.context && new SoundGl(this.context);
    }
    /** Null when this browser plays nothing; the shader runs all the same. */
    static async open(speaker, tell) {
        await speaker.audioWorklet.addModule(new URL('./speaker.js', import.meta.url));
        return new Sound(speaker, tell);
    }
    // What site.Sound is.
    gl() { return this.names; }
    ready(isAhead, hasPast) {
        this.isReady = true;
        this.isAhead = isAhead;
        this.hasPast = hasPast;
    }
    want(isAudible, isRead) {
        this.isAudible = isAudible;
        this.isRead = isRead;
        this.follow();
    }
    restart() {
        this.jump(0);
        this.left.fill(0);
        this.right.fill(0);
    }
    heard(samples) {
        const before = this.now;
        if (this.isPlaying)
            this.now = Math.max(before, Math.min(this.made, this.playedNow()));
        // A picture that reads the sound waits for it; else the sound waits for nothing, and is not made.
        else
            this.now = this.isRead && this.isReady ? Math.max(before, Math.min(this.made, before + samples)) : before + samples;
        if (Math.floor(this.now) !== Math.floor(before))
            this.version++;
    }
    position() { return Math.floor(this.now); }
    newest(left, right) {
        const from = this.position() - left.length;
        for (let i = 0; i < left.length; i++) {
            const at = from + i;
            const isKept = at >= this.begins && at < this.made;
            left[i] = isKept ? this.left[at % KEPT] ?? 0 : 0;
            right[i] = isKept ? this.right[at % KEPT] ?? 0 : 0;
        }
        return this.version;
    }
    /** What is heard fades out. */
    close() {
        if (this.isClosed)
            return;
        this.isClosed = true;
        this.stop();
        this.isReady = false;
        if (this.context)
            letGo(this.context);
        if (this.speaker.state !== 'running')
            this.end();
    }
    // The page's.
    /** Asked for by a tap, or by the start that a tap led to. The browser may still refuse to play. */
    setAudible(isAudible) {
        if (isAudible)
            void this.speaker.resume().catch(() => { });
        this.engine.setAudible(isAudible);
    }
    /** Before each frame of the picture. */
    update() { this.pump(); }
    order(order) { this.node.port.postMessage(order); }
    end() {
        if (this.speaker.state !== 'closed')
            void this.speaker.close();
    }
    /** Play, or stop, as is wished and as the browser lets it. */
    follow() {
        if (this.isClosed)
            return;
        const isRunning = this.speaker.state === 'running';
        if (this.isPlaying && !isRunning) {
            // Something else took the loudspeaker: it does not come back by itself.
            this.stop();
            this.engine.setAudible(false);
        }
        else if (this.isPlaying && !this.isAudible) {
            this.stop();
        }
        else if (!this.isPlaying && this.isAudible && isRunning && !this.isSuspending && this.isReady) {
            this.play();
        }
        if (this.isReady)
            this.tell(this.isPlaying);
    }
    play() {
        const first = Math.floor(this.now / BLOCK) * BLOCK;
        // What was made ahead for the picture goes on; one that was not made goes on where the picture is, or begins anew.
        if (first < this.begins || first > this.made)
            this.jump(this.hasPast ? 0 : first);
        else
            this.restartSpeaker();
        this.sent = Math.min(first, this.made);
        this.isPlaying = this.hasPlayed = true;
        this.order({ isOn: true });
        this.pump();
    }
    stop() {
        this.isPlaying = false;
        this.order({ isOn: false });
    }
    /** On from this sample, with nothing of what was before. */
    jump(first) {
        for (const batch of this.batches)
            this.drop(batch);
        this.batches = [];
        this.begins = this.drawn = this.made = this.sent = this.now = first;
        this.version++;
        this.restartSpeaker();
    }
    restartSpeaker() {
        this.told = null;
        this.order({ restarts: ++this.restarts });
    }
    hear(told) {
        if (told.isSilent && !this.isPlaying) {
            // Nobody listens: the phone need not play silence.
            if (this.isClosed)
                this.end();
            else if (this.hasPlayed && !this.isAudible && !this.isSuspending)
                this.suspend();
            return;
        }
        if (told.next >= 0 && told.restarts === this.restarts)
            this.told = told;
        if (told.gaps > this.gaps) {
            this.gaps = told.gaps;
            this.lead = Math.min(MOST_LEAD, this.lead + MORE_LEAD);
        }
        if (this.isPlaying)
            this.pump();
    }
    suspend() {
        this.isSuspending = true;
        void this.speaker.suspend().catch(() => { }).then(() => {
            this.isSuspending = false;
            // A tap came meanwhile.
            if (this.isAudible && !this.isClosed)
                this.setAudible(true);
        });
    }
    /** The sample at the loudspeaker now. */
    playedNow() {
        const { told, speaker } = this;
        return told ? told.next + (speaker.currentTime - told.at - (speaker.outputLatency || 0)) * speaker.sampleRate : this.now;
    }
    /** Take what the GPU has done, send it, and draw what is missing. */
    pump() {
        const { context, names } = this;
        if (!this.isReady || !context || !names)
            return;
        if (context.isContextLost()) {
            // The picture goes on, with its own time.
            this.close();
            this.tell(null);
            return;
        }
        this.collect(context);
        if (this.isPlaying)
            this.send();
        if (!this.isPlaying && !this.isRead)
            return;
        const due = this.isPlaying ? this.told ? this.told.next + (this.speaker.currentTime - this.told.at) * this.speaker.sampleRate : this.now : this.now;
        const ahead = this.isPlaying && this.isAhead ? FAR : Math.min(FAR, (this.isPlaying ? this.lead : UNHEARD) * this.speaker.sampleRate);
        while (this.batches.length < UNDER_WAY) {
            const blocks = Math.min(BATCH, Math.ceil((due + ahead - this.drawn) / BLOCK));
            if (blocks < LEAST)
                break;
            this.draw(context, names, blocks);
        }
    }
    draw(gl, names, blocks) {
        let buffer = this.free.pop();
        if (!buffer) {
            buffer = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, BATCH * BYTES, gl.STREAM_READ);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        }
        names.readInto(buffer);
        const first = this.drawn;
        for (let i = 0; i < blocks; i++) {
            this.engine.drawSound(this.drawn);
            this.drawn += BLOCK;
        }
        this.batches.push({ first, blocks, buffer, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) });
        gl.flush();
    }
    drop({ buffer, sync }) {
        this.context?.deleteSync(sync);
        this.free.push(buffer);
    }
    collect(gl) {
        for (let [batch] = this.batches; batch && (!batch.sync || gl.getSyncParameter(batch.sync, gl.SYNC_STATUS) === gl.SIGNALED); [batch] = this.batches) {
            this.batches.shift();
            const texels = new Float32Array(batch.blocks * BLOCK * 4);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, batch.buffer);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, texels);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            this.drop(batch);
            for (let block = 0; block < batch.blocks; block++)
                this.keep(batch.first + block * BLOCK, texels.subarray(block * BLOCK * 4));
        }
    }
    keep(first, texels) {
        const pairs = new Float32Array(2 * BLOCK);
        for (let i = 0; i < BLOCK; i++) {
            pairs[2 * i] = texels[4 * i] ?? 0;
            pairs[2 * i + 1] = texels[4 * i + 1] ?? 0;
        }
        const heard = this.engine.guardSound(first === this.begins, pairs);
        for (let i = 0; i < BLOCK; i++) {
            this.left[(first + i) % KEPT] = heard[2 * i] ?? 0;
            this.right[(first + i) % KEPT] = heard[2 * i + 1] ?? 0;
        }
        this.made = first + BLOCK;
    }
    send() {
        for (; this.sent < this.made; this.sent += BLOCK) {
            const pairs = new Float32Array(2 * BLOCK);
            for (let i = 0; i < BLOCK; i++) {
                pairs[2 * i] = this.left[(this.sent + i) % KEPT] ?? 0;
                pairs[2 * i + 1] = this.right[(this.sent + i) % KEPT] ?? 0;
            }
            this.order({ pairs, first: this.sent });
        }
    }
}
