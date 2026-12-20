// One pass while its shader is open: its program, its target with the history, and how often it was drawn.
import type { Pass, Size, Target, TextureFormat } from '../../format/run.ts';
import { Pace } from './pace.ts';
import type { Program } from './program.ts';
import type { Targets } from './targets.ts';

/** The size of a target: its own, or a share of the surface. */
function sizeOf({ size, scale = 1 }: Target, [width, height]: Size): Size {
	return size ?? [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}

interface Frames {
	/** The last complete frame. */
	last: WebGLTexture;
	/** Where the next one goes; the same texture in a pass without history. */
	next: WebGLTexture;
}

export interface PassOptions {
	surface: Size;
	/** An input reads it with mipmaps. */
	hasMipmaps: boolean;
	rate: number;
}

/**
 * A pass with history has two textures and draws into them in turn: while it draws a frame, it and others still
 * read the last one. Any other pass has one.
 */
export class OpenPass {
	readonly pass: Pass;
	readonly program: Program;
	readonly format: TextureFormat;
	size: Size;
	private readonly gl: WebGL2RenderingContext;
	private readonly targets: Targets;
	private readonly hasMipmaps: boolean;
	private readonly rate: number;
	private readonly pace: Pace;
	private frames: Frames;
	/** It was drawn in the frame that is being drawn. */
	private isDrawn = false;
	/** When it was drawn last, in seconds; null since the beginning. */
	private drawnAt: number | null = null;
	/** How often it was drawn since then. */
	private count = 0;

	/** Throws when the GPU cannot draw into such a target. */
	constructor(gl: WebGL2RenderingContext, targets: Targets, pass: Pass, program: Program, { surface, hasMipmaps, rate }: PassOptions) {
		this.gl = gl;
		this.targets = targets;
		this.pass = pass;
		this.program = program;
		this.format = pass.target.format ?? 'rgba8';
		this.hasMipmaps = hasMipmaps;
		this.rate = rate;
		this.pace = new Pace(pass.target.fps ?? 0, rate);
		this.size = sizeOf(pass.target, surface);
		this.frames = this.makeFrames();
		if (!targets.canDrawInto(this.frames.next)) throw new Error(`no target of ${this.format} at ${this.size.join('x')} on this GPU`);
	}

	private makeFrames(): Frames {
		const last = this.targets.create(this.size, this.format, this.hasMipmaps);
		const next = this.pass.history ? this.targets.create(this.size, this.format, this.hasMipmaps) : last;
		return { last, next };
	}

	private textures(): WebGLTexture[] {
		return [...new Set([this.frames.last, this.frames.next])];
	}

	/** The last complete frame. */
	get previous(): WebGLTexture {
		return this.frames.last;
	}

	/** What the frame being drawn has by now: the last frame, until this pass has been drawn. */
	get current(): WebGLTexture {
		return this.isDrawn ? this.frames.next : this.frames.last;
	}

	/** Black, and never drawn. */
	restart(): void {
		for (const texture of this.textures()) this.targets.clear(texture, this.size);
		this.isDrawn = false;
		this.drawnAt = null;
		this.count = 0;
		this.pace.restart();
	}

	/** Hold a picture as the last frame. */
	fill(picture: WebGLTexture): void {
		for (const texture of this.textures()) this.targets.copy(picture, 'linear', texture, this.size);
	}

	/** Follow the surface; what it held is stretched to the new size. */
	resize(surface: Size): void {
		const size = sizeOf(this.pass.target, surface);
		if (size[0] === this.size[0] && size[1] === this.size[1]) return;
		const old = this.frames;
		const held = this.textures();
		this.size = size;
		this.frames = this.makeFrames();
		this.targets.copy(old.last, 'nearest', this.frames.last, size);
		if (old.next !== old.last) this.targets.copy(old.next, 'nearest', this.frames.next, size);
		for (const texture of this.textures()) this.makeMipmaps(texture);
		for (const texture of held) this.gl.deleteTexture(texture);
	}

	/** Whether it is to be drawn at `time`; if so, it counts as drawn. */
	isDue(time: number): boolean {
		return this.pace.isDue(time);
	}

	/** Its frame at `time`: how many came before, how long ago the last was, and the texture to draw into. */
	begin(time: number): { frame: number; timeDelta: number; into: WebGLTexture } {
		const timeDelta = this.drawnAt === null ? 1 / this.rate : time - this.drawnAt;
		this.drawnAt = time;
		return { frame: this.count++, timeDelta, into: this.frames.next };
	}

	/** Its frame is drawn; the passes after it read it. */
	end(): void {
		this.makeMipmaps(this.frames.next);
		this.isDrawn = true;
	}

	/** Every pass of the frame is drawn: what was current is now the last frame. */
	completeFrame(): void {
		if (!this.isDrawn) return;
		const { last, next } = this.frames;
		this.frames = { last: next, next: last };
		this.isDrawn = false;
	}

	private makeMipmaps(texture: WebGLTexture): void {
		if (!this.hasMipmaps) return;
		const { gl } = this;
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.generateMipmap(gl.TEXTURE_2D);
	}
}
