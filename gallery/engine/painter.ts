// Draws a pass into a texture: its inputs on their texture units, its uniforms, and the triangle.
import type { Input } from '../../format/run.ts';
import type { OpenPass } from './pass.ts';
import { drawTriangle } from './program.ts';
import type { Samplers } from './samplers.ts';
import type { Targets } from './targets.ts';
import type { Textures } from './textures.ts';
import { setUniform } from './uniforms.ts';
import type { Reading } from './values.ts';

export interface Painting {
	pass: OpenPass;
	into: WebGLTexture;
	/** What its uniforms say; the painter adds what it knows of the pass. */
	reading: Omit<Reading, 'target' | 'ftimeMax'>;
	/** It is drawn as the initial content of another pass, before there is a first frame: it has no history yet. */
	isInitial?: boolean;
}

interface Source {
	texture: WebGLTexture;
	sampler: WebGLSampler;
}

export class Painter {
	private readonly gl: WebGL2RenderingContext;
	private readonly passes: ReadonlyMap<string, OpenPass>;
	private readonly targets: Targets;
	private readonly textures: Textures;
	private readonly samplers: Samplers;

	constructor(gl: WebGL2RenderingContext, passes: ReadonlyMap<string, OpenPass>, targets: Targets, textures: Textures, samplers: Samplers) {
		this.gl = gl;
		this.passes = passes;
		this.targets = targets;
		this.textures = textures;
		this.samplers = samplers;
	}

	draw({ pass, into, reading, isInitial = false }: Painting): void {
		const { gl } = this;
		const { pass: { inputs, ftimeMax }, program, size } = pass;
		const ofPass = { ...reading, target: size, ftimeMax };
		this.targets.clear(into, size);
		gl.useProgram(program.handle);
		// An input has the unit of its place in the list; samplers that are no input take the units after them.
		let units = inputs.length;
		for (const uniform of program.uniforms) {
			const isCube = uniform.type === gl.SAMPLER_CUBE;
			if (!isCube && uniform.type !== gl.SAMPLER_2D) {
				setUniform(gl, uniform, ofPass);
				continue;
			}
			const place = inputs.findLastIndex(input => input.name === uniform.name);
			const input = inputs[place];
			const unit = input ? place : units++;
			const { texture, sampler } = input ? this.sourceOf(input, pass, isInitial) : this.sourceWithoutInput(uniform.name, isCube, pass, isInitial);
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(isCube ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, texture);
			gl.bindSampler(unit, sampler);
			gl.uniform1i(uniform.location, unit);
		}
		drawTriangle(gl);
		for (let unit = 0; unit < units; unit++) gl.bindSampler(unit, null);
	}

	private sourceOf(input: Input, reader: OpenPass, isInitial: boolean): Source {
		return { texture: this.textureOf(input, reader, isInitial), sampler: this.samplers.of(input) };
	}

	private textureOf(input: Input, reader: OpenPass, isInitial: boolean): WebGLTexture {
		switch (input.kind) {
			case 'image': return this.textures.picture(input);
			case 'engine': return input.name === 'backbuffer' ? this.historyOf(reader, isInitial) : this.textures.camera;
			case 'pass': {
				const read = this.passes.get(input.ref);
				if (!read) throw new Error(`${input.ref} is no pass`);
				return input.previous ? read.previous : read.current;
			}
		}
	}

	/** A sampler that no `#pragma se input` describes: one of the app's own by its name, else black. */
	private sourceWithoutInput(name: string, isCube: boolean, reader: OpenPass, isInitial: boolean): Source {
		const sampler = this.samplers.plain();
		if (isCube) return { texture: this.textures.blackCube, sampler };
		if (name === 'backbuffer') return { texture: this.historyOf(reader, isInitial), sampler };
		if (name === 'cameraBack' || name === 'cameraFront') return { texture: this.textures.camera, sampler };
		return { texture: this.textures.black, sampler };
	}

	private historyOf(reader: OpenPass, isInitial: boolean): WebGLTexture {
		return isInitial ? this.textures.black : reader.previous;
	}
}
