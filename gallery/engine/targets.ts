// The textures that are drawn into, and the ways to get a picture into one that need no pass.
import type { Filter, Size, TextureFormat } from '../../format/run.ts';
import { compilePass, drawTriangle, type Program } from './program.ts';
import type { Samplers } from './samplers.ts';

const COPY = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform vec2 size;
uniform bool isOpaque;
out vec4 colour;
void main() {
	colour = texture(picture, gl_FragCoord.xy / size);
	if (isOpaque) colour.a = 1.0;
}`;

export class Targets {
	private readonly gl: WebGL2RenderingContext;
	private readonly samplers: Samplers;
	private readonly framebuffer: WebGLFramebuffer;
	private readonly copier: Program;

	constructor(gl: WebGL2RenderingContext, samplers: Samplers) {
		this.gl = gl;
		this.samplers = samplers;
		this.framebuffer = gl.createFramebuffer();
		this.copier = compilePass(gl, { source: COPY, es3: true });
	}

	create([width, height]: Size, format: TextureFormat, hasMipmaps: boolean): WebGLTexture {
		const { gl } = this;
		const texture = gl.createTexture();
		const levels = hasMipmaps ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texStorage2D(gl.TEXTURE_2D, levels, format === 'rgba16f' ? gl.RGBA16F : gl.RGBA8, width, height);
		return texture;
	}

	/** Whether this GPU can draw into a texture of this kind. */
	canDrawInto(texture: WebGLTexture): boolean {
		const { gl } = this;
		this.attach(texture);
		return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost();
	}

	/** Make a texture black; what is drawn next goes into it. */
	clear(texture: WebGLTexture, [width, height]: Size): void {
		const { gl } = this;
		this.attach(texture);
		gl.viewport(0, 0, width, height);
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}

	/** Fill a texture with a picture, stretched to its size. */
	copy(picture: WebGLTexture, filter: Filter, into: WebGLTexture, size: Size): void {
		this.attach(into);
		this.drawCopy(picture, filter, size, false);
	}

	/** The same, opaque, as a picture is shown. */
	copyOpaque(picture: WebGLTexture, filter: Filter, into: WebGLTexture, size: Size): void {
		this.attach(into);
		this.drawCopy(picture, filter, size, true);
	}

	/** The same, on the canvas. */
	show(picture: WebGLTexture, filter: Filter, size: Size): void {
		const { gl } = this;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		this.drawCopy(picture, filter, size, true);
	}

	private attach(texture: WebGLTexture): void {
		const { gl } = this;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
	}

	private drawCopy(picture: WebGLTexture, filter: Filter, [width, height]: Size, isOpaque: boolean): void {
		const { gl } = this;
		const { handle } = this.copier;
		gl.viewport(0, 0, width, height);
		gl.useProgram(handle);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, picture);
		gl.bindSampler(0, this.samplers.plain(filter));
		gl.uniform1i(gl.getUniformLocation(handle, 'picture'), 0);
		gl.uniform2f(gl.getUniformLocation(handle, 'size'), width, height);
		gl.uniform1i(gl.getUniformLocation(handle, 'isOpaque'), isOpaque ? 1 : 0);
		drawTriangle(gl);
		gl.bindSampler(0, null);
	}
}
