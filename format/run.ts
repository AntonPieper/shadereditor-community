// What a shader becomes once it is loaded (FORMAT.md, runs/): includes expanded, directives read, pictures
// packed in. The app's loader makes it (java/reader, build/project.ts) and the engine draws it.

/** How a texture is read between its texels, and how a picture is scaled. */
export type Filter = 'nearest' | 'linear';
export type Mipmap = 'none' | Filter;
export type Wrap = 'clamp' | 'repeat' | 'mirror';
export type TextureFormat = 'rgba8' | 'rgba16f';
export type Size = [width: number, height: number];

/** The sampler settings of one input. */
export interface SamplerSettings {
	min: Filter;
	mag: Filter;
	mip: Mipmap;
	/** How it wraps from left to right, and from bottom to top. */
	ws: Wrap;
	wt: Wrap;
}

interface InputBase extends SamplerSettings {
	/** The sampler uniform it is bound to. */
	name: string;
	/** A picture read as a cubemap: six square faces side by side, +X, -X, +Y, -Y, +Z, -Z. */
	cube: boolean;
	/** A pass read as it was in the frame before. */
	previous: boolean;
}

/** `backbuffer` or a camera. */
export interface EngineInput extends InputBase {
	kind: 'engine';
}

export interface ImageInput extends InputBase {
	kind: 'image';
	/** A key of the job's `images`. */
	ref: string;
}

export interface PassInput extends InputBase {
	kind: 'pass';
	/** The id of a pass. */
	ref: string;
}

/** A sampler uniform bound by `#pragma se input`. */
export type Input = EngineInput | ImageInput | PassInput;

/** The output texture of a pass, as `#pragma se target` says; all of it is missing when there is no such line. */
export interface Target {
	/** There is such a line, and where. */
	seen?: true;
	line?: number;
	/** A share of the surface, above 0 and at most 1; it and `size` exclude each other. */
	scale?: number;
	size?: Size;
	format?: TextureFormat;
	/** How the running shader is scaled to the surface. */
	present?: Filter;
	/** Draws a second, where it is not every frame. */
	fps?: number;
}

/** A shader file that is compiled as its own program. */
export interface Pass {
	/** Its path in the author's folder. */
	id: string;
	/** What a message calls it. */
	name: string;
	/** GLSL, with the includes in it and the directives out of it. */
	source: string;
	/** GLSL ES 3.00; else 1.00. */
	es3: boolean;
	/** Its last frame is kept, because a pass reads it. */
	history: boolean;
	/** It is drawn in every frame; a pass that is not only gives another one its initial content. */
	frameLoop: boolean;
	/** The period of `ftime`, in seconds. */
	ftimeMax: number;
	target: Target;
	/** What its history holds before the first frame: an image or a pass, by its key or id; null for black. */
	initial: string | null;
	inputs: Input[];
}

/** A PNG or JPEG, its bytes in base64. */
export interface Image {
	b64: string;
	mime: 'image/png' | 'image/jpeg';
}

/** Everything it takes to draw a shader. */
export interface Job {
	passes: Pass[];
	/** The ids of the passes of a frame, in the order they are drawn. */
	order: string[];
	/** The id of the running shader: the pass whose picture is shown. */
	entry: string;
	images: Record<string, Image>;
}

/** A file of runs/. */
export interface RunFile extends Job {
	version: 1;
}

/** What the driver says of a pass that it refuses. */
export interface CompileError {
	/** The id of the pass. */
	pass: string;
	log: string;
}
