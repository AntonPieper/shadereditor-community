// A shader's own sound. The app's engine draws it, in blocks of 256 samples (EngineSound.java), into a context of its
// own: here blocks are asked for as far ahead as is needed, read back without waiting for the GPU, kept for a picture
// that reads them, and sent to the browser's thread for audio (speaker.ts), which says how far it is: that is the clock.
import { letGo, type AppEngine } from './engine.ts';
import { Gl } from './gl.ts';
import type { Order, Told } from './speaker.ts';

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
	private readonly context: WebGL2RenderingContext;
	private buffer: WebGLBuffer | null = null;
	private offset = 0;

	constructor(context: WebGL2RenderingContext) {
		super(context);
		this.context = context;
	}

	/** Until the next call, blocks go into this one behind each other. */
	readInto(buffer: WebGLBuffer): void {
		this.buffer = buffer;
		this.offset = 0;
	}

	override readPixels(x: number, y: number, width: number, height: number, format: number, type: number, to: Uint8Array): void {
		const { context, buffer } = this;
		if (!buffer) return super.readPixels(x, y, width, height, format, type, to);
		context.bindBuffer(context.PIXEL_PACK_BUFFER, buffer);
		context.readPixels(x, y, width, height, format, type, this.offset);
		context.bindBuffer(context.PIXEL_PACK_BUFFER, null);
		this.offset += BYTES;
	}

	/** Asking waits until the GPU's process has read all it was told. */
	override getError(): number { return this.buffer ? 0 : super.getError(); }
}

interface Batch {
	first: number;
	blocks: number;
	buffer: WebGLBuffer;
	sync: WebGLSync | null;
}

export class Sound {
	/** Who draws; set before a shader is shown. */
	engine!: AppEngine;
	private readonly speaker: AudioContext;
	private readonly node: AudioWorkletNode;
	private readonly context: WebGL2RenderingContext | null;
	private readonly names: SoundGl | null;
	private readonly tell: (isHeard: boolean | null) => void;
	private readonly left = new Float32Array(KEPT);
	private readonly right = new Float32Array(KEPT);
	private readonly free: WebGLBuffer[] = [];
	private batches: Batch[] = [];
	/** The samples before these are drawn, are kept, and are sent. */
	private drawn = 0;
	private made = 0;
	private sent = 0;
	/** The first that is kept. */
	private begins = 0;
	/** The sample heard now, or shown while nothing is heard. */
	private now = 0;
	/** Changes with it. */
	private version = 0;
	private lead: number;
	private gaps = 0;
	/** How often the speaker was told to begin anew: what it says of before is void. */
	private restarts = 0;
	private isReady = false;
	private isAhead = false;
	private hasPast = false;
	/** The person's wish, the picture's, and whether it is played: only while the browser plays anything. */
	private isAudible = false;
	private isRead = false;
	private isPlaying = false;
	private hasPlayed = false;
	/** It was told to rest: until it does, nothing is played. */
	private isSuspending = false;
	private isClosed = false;
	/** What is told: the sample at a time of the speaker's. */
	private told: Told | null = null;

	private constructor(speaker: AudioContext, tell: (isHeard: boolean | null) => void) {
		this.speaker = speaker;
		this.tell = tell;
		// The browser takes as much at once as its latency.
		this.lead = LEAD + speaker.baseLatency;
		this.node = new AudioWorkletNode(speaker, 'speaker', { numberOfInputs: 0, outputChannelCount: [2] });
		this.node.connect(speaker.destination);
		this.node.port.onmessage = ({ data }: MessageEvent<Told>) => this.hear(data);
		speaker.onstatechange = () => this.follow();
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 1;
		this.context = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
		this.names = this.context && new SoundGl(this.context);
	}

	/** Null when this browser plays nothing; the shader runs all the same. */
	static async open(speaker: AudioContext, tell: (isHeard: boolean | null) => void): Promise<Sound> {
		await speaker.audioWorklet.addModule(new URL('./speaker.js', import.meta.url));
		return new Sound(speaker, tell);
	}

	// What site.Sound is.

	gl(): Gl | null { return this.names; }

	ready(isAhead: boolean, hasPast: boolean): void {
		this.isReady = true;
		this.isAhead = isAhead;
		this.hasPast = hasPast;
	}

	want(isAudible: boolean, isRead: boolean): void {
		this.isAudible = isAudible;
		this.isRead = isRead;
		this.follow();
	}

	restart(): void {
		this.jump(0);
		this.left.fill(0);
		this.right.fill(0);
	}

	heard(samples: number): void {
		const before = this.now;
		if (this.isPlaying) this.now = Math.max(before, Math.min(this.made, this.playedNow()));
		// A picture that reads the sound waits for it; else the sound waits for nothing, and is not made.
		else this.now = this.isRead && this.isReady ? Math.max(before, Math.min(this.made, before + samples)) : before + samples;
		if (Math.floor(this.now) !== Math.floor(before)) this.version++;
	}

	position(): number { return Math.floor(this.now); }

	newest(left: Float32Array, right: Float32Array): number {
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
	close(): void {
		if (this.isClosed) return;
		this.isClosed = true;
		this.stop();
		this.isReady = false;
		if (this.context) letGo(this.context);
		if (this.speaker.state !== 'running') this.end();
	}

	// The page's.

	/** Asked for by a tap, or by the start that a tap led to. The browser may still refuse to play. */
	setAudible(isAudible: boolean): void {
		if (isAudible) void this.speaker.resume().catch(() => { /* it stays silent, which is told */ });
		this.engine.setAudible(isAudible);
	}

	/** Before each frame of the picture. */
	update(): void { this.pump(); }

	private order(order: Order): void { this.node.port.postMessage(order); }

	private end(): void {
		if (this.speaker.state !== 'closed') void this.speaker.close();
	}

	/** Play, or stop, as is wished and as the browser lets it. */
	private follow(): void {
		if (this.isClosed) return;
		const isRunning = this.speaker.state === 'running';
		if (this.isPlaying && !isRunning) {
			// Something else took the loudspeaker: it does not come back by itself.
			this.stop();
			this.engine.setAudible(false);
		} else if (this.isPlaying && !this.isAudible) {
			this.stop();
		} else if (!this.isPlaying && this.isAudible && isRunning && !this.isSuspending && this.isReady) {
			this.play();
		}
		if (this.isReady) this.tell(this.isPlaying);
	}

	private play(): void {
		const first = Math.floor(this.now / BLOCK) * BLOCK;
		// What was made ahead for the picture goes on; one that was not made goes on where the picture is, or begins anew.
		if (first < this.begins || first > this.made) this.jump(this.hasPast ? 0 : first);
		else this.restartSpeaker();
		this.sent = Math.min(first, this.made);
		this.isPlaying = this.hasPlayed = true;
		this.order({ isOn: true });
		this.pump();
	}

	private stop(): void {
		this.isPlaying = false;
		this.order({ isOn: false });
	}

	/** On from this sample, with nothing of what was before. */
	private jump(first: number): void {
		for (const batch of this.batches) this.drop(batch);
		this.batches = [];
		this.begins = this.drawn = this.made = this.sent = this.now = first;
		this.version++;
		this.restartSpeaker();
	}

	private restartSpeaker(): void {
		this.told = null;
		this.order({ restarts: ++this.restarts });
	}

	private hear(told: Told): void {
		if (told.isSilent && !this.isPlaying) {
			// Nobody listens: the phone need not play silence.
			if (this.isClosed) this.end();
			else if (this.hasPlayed && !this.isAudible && !this.isSuspending) this.suspend();
			return;
		}
		if (told.next >= 0 && told.restarts === this.restarts) this.told = told;
		if (told.gaps > this.gaps) {
			this.gaps = told.gaps;
			this.lead = Math.min(MOST_LEAD, this.lead + MORE_LEAD);
		}
		if (this.isPlaying) this.pump();
	}

	private suspend(): void {
		this.isSuspending = true;
		void this.speaker.suspend().catch(() => { /* it is closed */ }).then(() => {
			this.isSuspending = false;
			// A tap came meanwhile.
			if (this.isAudible && !this.isClosed) this.setAudible(true);
		});
	}

	/** The sample at the loudspeaker now. */
	private playedNow(): number {
		const { told, speaker } = this;
		return told ? told.next + (speaker.currentTime - told.at - (speaker.outputLatency || 0)) * speaker.sampleRate : this.now;
	}

	/** Take what the GPU has done, send it, and draw what is missing. */
	private pump(): void {
		const { context, names } = this;
		if (!this.isReady || !context || !names) return;
		if (context.isContextLost()) {
			// The picture goes on, with its own time.
			this.close();
			this.tell(null);
			return;
		}
		this.collect(context);
		if (this.isPlaying) this.send();
		if (!this.isPlaying && !this.isRead) return;
		const due = this.isPlaying ? this.told ? this.told.next + (this.speaker.currentTime - this.told.at) * this.speaker.sampleRate : this.now : this.now;
		const ahead = this.isPlaying && this.isAhead ? FAR : Math.min(FAR, (this.isPlaying ? this.lead : UNHEARD) * this.speaker.sampleRate);
		while (this.batches.length < UNDER_WAY) {
			const blocks = Math.min(BATCH, Math.ceil((due + ahead - this.drawn) / BLOCK));
			if (blocks < LEAST) break;
			this.draw(context, names, blocks);
		}
	}

	private draw(gl: WebGL2RenderingContext, names: SoundGl, blocks: number): void {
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

	private drop({ buffer, sync }: Batch): void {
		this.context?.deleteSync(sync);
		this.free.push(buffer);
	}

	private collect(gl: WebGL2RenderingContext): void {
		for (let [batch] = this.batches; batch && (!batch.sync || gl.getSyncParameter(batch.sync, gl.SYNC_STATUS) === gl.SIGNALED); [batch] = this.batches) {
			this.batches.shift();
			const texels = new Float32Array(batch.blocks * BLOCK * 4);
			gl.bindBuffer(gl.PIXEL_PACK_BUFFER, batch.buffer);
			gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, texels);
			gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
			this.drop(batch);
			for (let block = 0; block < batch.blocks; block++) this.keep(batch.first + block * BLOCK, texels.subarray(block * BLOCK * 4));
		}
	}

	private keep(first: number, texels: Float32Array): void {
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

	private send(): void {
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
