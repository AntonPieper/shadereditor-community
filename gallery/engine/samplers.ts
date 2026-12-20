// The sampler settings of an input as a WebGL sampler object.
import type { Filter, Mipmap, SamplerSettings, Wrap } from '../../format/run.ts';

/** Plain reading, for what no input describes. */
const PLAIN: SamplerSettings = { min: 'nearest', mag: 'nearest', mip: 'none', ws: 'clamp', wt: 'clamp' };

export class Samplers {
	private readonly gl: WebGL2RenderingContext;
	/** Inputs with the same settings share one. */
	private readonly made = new Map<string, WebGLSampler>();

	constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
	}

	of(settings: SamplerSettings): WebGLSampler {
		const { min, mag, mip, ws, wt } = settings;
		const key = [min, mag, mip, ws, wt].join();
		let sampler = this.made.get(key);
		if (!sampler) {
			sampler = this.make(settings);
			this.made.set(key, sampler);
		}
		return sampler;
	}

	/** Plain reading with a filter. */
	plain(filter: Filter = 'nearest'): WebGLSampler {
		return this.of({ ...PLAIN, min: filter, mag: filter });
	}

	private make({ min, mag, mip, ws, wt }: SamplerSettings): WebGLSampler {
		const { gl } = this;
		const sampler = gl.createSampler();
		gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, filterMode(gl, min, mip));
		gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filterMode(gl, mag, 'none'));
		gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, wrapMode(gl, ws));
		gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, wrapMode(gl, wt));
		return sampler;
	}
}

function filterMode(gl: WebGL2RenderingContext, filter: Filter, mipmap: Mipmap): GLenum {
	const modes: Record<Mipmap, Record<Filter, GLenum>> = {
		none: { nearest: gl.NEAREST, linear: gl.LINEAR },
		nearest: { nearest: gl.NEAREST_MIPMAP_NEAREST, linear: gl.LINEAR_MIPMAP_NEAREST },
		linear: { nearest: gl.NEAREST_MIPMAP_LINEAR, linear: gl.LINEAR_MIPMAP_LINEAR },
	};
	return modes[mipmap][filter];
}

function wrapMode(gl: WebGL2RenderingContext, wrap: Wrap): GLenum {
	switch (wrap) {
		case 'clamp': return gl.CLAMP_TO_EDGE;
		case 'repeat': return gl.REPEAT;
		case 'mirror': return gl.MIRRORED_REPEAT;
	}
}
