// OpenGL ES 3 for the app's engine (java/page/site/Gl.java), by WebGL 2. Objects and places of uniforms are numbers
// there, 0 and -1 for none. What a browser does not have is made up for here: an external texture, which is what
// Android's cameras draw into, is an ordinary one, and a shader of GLSL ES 1.00 that is refused is tried as 3.00.

/** GL_OES_EGL_image_external. */
const TEXTURE_EXTERNAL = 0x8D65;
const SAMPLER_EXTERNAL = 0x8D66;

/** GL_PRIMITIVE_RESTART_FIXED_INDEX: WebGL 2 has it on for good, and knows no switch for it. */
const PRIMITIVE_RESTART = 0x8D69;

/** GL_MAJOR_VERSION and GL_MINOR_VERSION. */
const MAJOR_VERSION = 0x821B;
const MINOR_VERSION = 0x821C;

/** What the app's drivers know of a context by its name, and here by another. */
const EXTENSIONS = ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear', 'KHR_parallel_shader_compile'];

interface Shader {
	handle: WebGLShader;
	type: GLenum;
	/** As the app wrote it. */
	text: string;
	/** It compiled as 3.00 only. */
	isLifted: boolean;
	/** What it was given to. */
	program: Program | null;
}

interface Program {
	handle: WebGLProgram;
	vertex: Shader | null;
	fragment: Shader | null;
	/** Null until they are asked for, which waits for the link. */
	uniforms: WebGLActiveInfo[] | null;
}

/** The app's camera samplers, by name. */
const EXTERNAL_SAMPLER = /\bsamplerExternalOES\b(\s+(\w+))?/g;
const EXTERNAL_EXTENSION = /^[ \t]*#[ \t]*extension[ \t]+GL_OES_EGL_image_external\w*.*$/mg;

/** Every line stays where it is. */
const withoutExternal = (text: string): string => text.replace(EXTERNAL_EXTENSION, '').replace(EXTERNAL_SAMPLER, 'sampler2D$1');

/**
 * A browser holds GLSL ES 1.00 to the loop rules of its Appendix A and knows no extension of it that became part of
 * 3.00; a phone's driver, on a context of OpenGL ES 3, does neither. The lines keep their numbers.
 */
const liftFragment = (text: string): string => '#version 300 es\nout highp vec4 seFragColor;\n#line 1\n' + text
	.replace(/^[ \t]*#[ \t]*(version|extension)\b.*$/mg, '')
	.replace(/\bgl_FragColor\b/g, 'seFragColor')
	.replace(/\bvarying\b/g, 'in')
	.replace(/\btexture(2D|Cube)Lod(EXT)?\b/g, 'textureLod')
	.replace(/\btexture2DProj\b/g, 'textureProj')
	.replace(/\btexture(2D|Cube)\b/g, 'texture');

const liftVertex = (text: string): string => '#version 300 es\n' + text.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out');

/** Objects of WebGL by the numbers the app has for them. */
class Names<T> {
	private readonly objects: (T | undefined)[] = [undefined];

	add(object: T): number {
		return this.objects.push(object) - 1;
	}

	get(name: number): T | null {
		return this.objects[name] ?? null;
	}

	/** Of one that must be there. */
	need(name: number): T {
		const object = this.objects[name];
		if (object === undefined) throw new Error(`there is no object ${name}`);
		return object;
	}

	remove(name: number): T | null {
		const object = this.get(name);
		this.objects[name] = undefined;
		return object;
	}

	nameOf(object: T): number {
		return Math.max(0, this.objects.indexOf(object));
	}
}

export class Gl {
	private readonly gl: WebGL2RenderingContext;
	/**
	 * Said when a frame is timed (player.ts): whether it is only tried. The driver builds a program for the card when
	 * it is first drawn, which takes seconds with a large shader and is no sign of what a frame costs.
	 */
	private readonly isTried: (() => boolean) | undefined;
	/** The programs that have been drawn; the one in use; whether a capture runs. */
	private readonly built = new WeakSet<WebGLProgram>();
	private used: WebGLProgram | null = null;
	private isCapturing = false;
	/** Signals once the card has built the programs first drawn since it was taken. */
	private building: WebGLSync | null = null;
	private readonly textures = new Names<WebGLTexture>();
	private readonly framebuffers = new Names<WebGLFramebuffer>();
	private readonly samplers = new Names<WebGLSampler>();
	private readonly shaders = new Names<Shader>();
	private readonly programs = new Names<Program>();
	private readonly locations: WebGLUniformLocation[] = [];
	private readonly buffers = new Names<WebGLBuffer>();
	private readonly arrays = new Names<WebGLVertexArrayObject>();
	private readonly queries = new Names<WebGLQuery>();
	private readonly syncs = new Names<WebGLSync>();
	private hasCorners = false;
	private mayHaveFailed = true;
	/** Something was drawn since errors were asked for last. */
	private hasDrawn = false;

	constructor(gl: WebGL2RenderingContext, isTried?: () => boolean) {
		this.gl = gl;
		this.isTried = isTried;
		for (const extension of EXTENSIONS) gl.getExtension(extension);
	}

	/** The picture that a texture of the app's is. */
	texture(name: number): WebGLTexture | null {
		return this.textures.get(name);
	}

	// State

	activeTexture(unit: number): void { this.gl.activeTexture(unit); }
	disable(what: number): void { if (what !== PRIMITIVE_RESTART) this.gl.disable(what); }
	enable(what: number): void { if (what !== PRIMITIVE_RESTART) this.gl.enable(what); }
	isEnabled(what: number): boolean { return this.gl.isEnabled(what); }
	viewport(x: number, y: number, width: number, height: number): void { this.gl.viewport(x, y, width, height); }

	/** To ask waits until the GPU's process has read all it was told: only after a call that can fail for want of memory, or of a format. */
	getError(): number {
		if (!this.mayHaveFailed) return 0;
		const error = this.gl.getError();
		this.mayHaveFailed = error !== 0;
		this.hasDrawn = false;
		return error;
	}

	/** Before a call whose own error the app asks for: that of a draw, which nobody asked for, is not said of this one. */
	private risk(): void {
		const isFirst = !this.mayHaveFailed;
		this.mayHaveFailed = true;
		if (isFirst && this.hasDrawn) while (this.getError());
		this.mayHaveFailed = true;
	}

	isContextLost(): boolean { return this.gl.isContextLost(); }

	getInteger(name: number): number {
		// WebGL 2 is OpenGL ES 3.0 and has no name for that.
		if (name === MAJOR_VERSION) return 3;
		if (name === MINOR_VERSION) return 0;
		const value: unknown = this.gl.getParameter(name);
		if (name === this.gl.FRAMEBUFFER_BINDING) return value ? this.framebuffers.nameOf(value) : 0;
		return Number(value);
	}

	/** Of a parameter that has more numbers than one. */
	getFloats(name: number, values: Float32Array, at: number): void { values.set(this.gl.getParameter(name) as Float32Array, at); }

	/** With GL_ in front of each, as OpenGL has them. */
	getExtensions(): string {
		return (this.gl.getSupportedExtensions() ?? []).map(name => `GL_${name}`).join(' ');
	}

	// Drawing

	clearColor(red: number, green: number, blue: number, alpha: number): void { this.gl.clearColor(red, green, blue, alpha); }
	clear(mask: number): void { this.hasDrawn = true; if (!this.leavesOut()) this.gl.clear(mask); }
	blendFuncSeparate(source: number, target: number, sourceAlpha: number, targetAlpha: number): void { this.gl.blendFuncSeparate(source, target, sourceAlpha, targetAlpha); }
	drawArraysInstanced(mode: number, first: number, count: number, copies: number): void { this.draw(() => this.gl.drawArraysInstanced(mode, first, count, copies)); }
	drawArrays(mode: number, first: number, count: number): void { this.draw(() => this.gl.drawArrays(mode, first, count)); }

	/**
	 * A program's first draw is made twice: into no pixel, which builds it, with a fence after it, and then as it is
	 * asked for. While a shader is only tried, a frame that builds draws nothing else: a frame that never ends would
	 * hide whether its programs were ever built, and the shader starts anew after the trial. Nor does it clear: Chrome
	 * on a Mac loses later draws into a target of whole numbers that was cleared again and again without one. A capture
	 * cannot be made twice.
	 */
	private draw(draw: () => void): void {
		const { gl, used, isTried } = this;
		this.hasDrawn = true;
		if (!isTried) return draw();
		if (used && !this.built.has(used)) {
			this.built.add(used);
			if (this.isCapturing) draw();
			else {
				gl.enable(gl.SCISSOR_TEST);
				gl.scissor(0, 0, 0, 0);
				draw();
				gl.disable(gl.SCISSOR_TEST);
			}
			gl.deleteSync(this.building);
			this.building = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
			if (!this.isCapturing && !isTried()) draw();
		} else if (!this.leavesOut()) {
			draw();
		}
	}

	/** Whether this frame builds and is only tried. */
	private leavesOut(): boolean {
		return this.building !== null && !this.isCapturing && this.isTried?.() === true;
	}

	/** The fence of what was built since the last call, if anything was; it is the caller's from now on. */
	takeBuilding(): WebGLSync | null {
		const { building } = this;
		this.building = null;
		return building;
	}

	/** The app waits for its first frame. A page does not wait: a heavy shader would hold it up (player.ts). */
	finish(): void { this.gl.flush(); }

	disableVertexAttribArray(location: number): void { this.gl.disableVertexAttribArray(location); }
	enableVertexAttribArray(location: number): void { this.gl.enableVertexAttribArray(location); }

	setCorners(location: number, corners: Uint8Array): void {
		if (this.hasCorners) return;
		const { gl } = this;
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
		gl.vertexAttribPointer(location, 2, gl.BYTE, false, 0, 0);
		this.hasCorners = true;
	}

	// Buffers and vertex arrays

	createBuffer(): number { return this.buffers.add(this.gl.createBuffer()); }
	deleteBuffer(buffer: number): void { this.gl.deleteBuffer(this.buffers.remove(buffer)); }
	bindBuffer(target: number, buffer: number): void { this.gl.bindBuffer(target, this.buffers.get(buffer)); }
	bindBufferBase(target: number, index: number, buffer: number): void { this.gl.bindBufferBase(target, index, this.buffers.get(buffer)); }

	bufferData(target: number, data: number | Uint8Array, usage: number): void {
		this.risk();
		if (typeof data === 'number') this.gl.bufferData(target, data, usage);
		else this.gl.bufferData(target, data, usage);
	}

	copyBufferSubData(from: number, to: number, fromAt: number, toAt: number, size: number): void { this.gl.copyBufferSubData(from, to, fromAt, toAt, size); }
	getBufferSubData(target: number, offset: number, to: Uint8Array): void { this.gl.getBufferSubData(target, offset, to); }
	createVertexArray(): number { return this.arrays.add(this.gl.createVertexArray()); }
	deleteVertexArray(array: number): void { this.gl.deleteVertexArray(this.arrays.remove(array)); }
	bindVertexArray(array: number): void { this.gl.bindVertexArray(this.arrays.get(array)); }
	vertexAttribPointer(location: number, size: number, type: number, normalized: boolean, stride: number, offset: number): void { this.gl.vertexAttribPointer(location, size, type, normalized, stride, offset); }
	vertexAttrib1f(location: number, value: number): void { this.gl.vertexAttrib1f(location, value); }
	drawElements(mode: number, count: number, type: number, offset: number): void { this.draw(() => this.gl.drawElements(mode, count, type, offset)); }

	// Queries, fences, captures and reading back

	createQuery(): number { return this.queries.add(this.gl.createQuery()); }
	deleteQuery(query: number): void { this.gl.deleteQuery(this.queries.remove(query)); }
	beginQuery(target: number, query: number): void { this.gl.beginQuery(target, this.queries.need(query)); }
	endQuery(target: number): void { this.gl.endQuery(target); }
	getQueryParameter(query: number, name: number): number { return Number(this.gl.getQueryParameter(this.queries.need(query), name)); }

	fenceSync(condition: number, flags: number): number {
		const sync = this.gl.fenceSync(condition, flags);
		return sync ? this.syncs.add(sync) : 0;
	}

	clientWaitSync(fence: number, flags: number): number { return this.gl.clientWaitSync(this.syncs.need(fence), flags, 0); }
	deleteSync(fence: number): void { this.gl.deleteSync(this.syncs.remove(fence)); }
	transformFeedbackVaryings(program: number, names: string, mode: number): void { this.gl.transformFeedbackVaryings(this.programs.need(program).handle, names.split('\n'), mode); }
	beginTransformFeedback(mode: number): void { this.isCapturing = true; this.gl.beginTransformFeedback(mode); }
	endTransformFeedback(): void { this.isCapturing = false; this.gl.endTransformFeedback(); }
	readPixels(x: number, y: number, width: number, height: number, format: number, type: number, to: Uint8Array): void { this.risk(); this.gl.readPixels(x, y, width, height, format, type, this.texels(type, to)!); }
	readPixelsIntoBuffer(x: number, y: number, width: number, height: number, format: number, type: number, offset: number): void { this.gl.readPixels(x, y, width, height, format, type, offset); }

	// Textures

	createTexture(): number { return this.textures.add(this.gl.createTexture()); }
	deleteTexture(texture: number): void { this.gl.deleteTexture(this.textures.remove(texture)); }
	generateMipmap(target: number): void { this.risk(); this.gl.generateMipmap(target); }

	bindTexture(target: number, texture: number): void {
		this.gl.bindTexture(target === TEXTURE_EXTERNAL ? this.gl.TEXTURE_2D : target, this.textures.get(texture));
	}

	texParameteri(target: number, name: number, value: number): void {
		this.gl.texParameteri(target === TEXTURE_EXTERNAL ? this.gl.TEXTURE_2D : target, name, value);
	}

	texImage2D(target: number, level: number, internal: number, width: number, height: number, format: number, type: number, pixels: Uint8Array | null): void {
		this.risk();
		this.gl.texImage2D(target, level, internal, width, height, 0, format, type, this.texels(type, pixels));
	}

	texStorage2D(target: number, levels: number, internal: number, width: number, height: number): void { this.risk(); this.gl.texStorage2D(target, levels, internal, width, height); }
	pixelStorei(name: number, value: number): void { this.gl.pixelStorei(name, value); }

	texSubImage2D(target: number, level: number, x: number, y: number, width: number, height: number, format: number, type: number, pixels: Uint8Array): void {
		this.risk();
		this.gl.texSubImage2D(target, level, x, y, width, height, format, type, this.texels(type, pixels));
	}

	texImage3D(target: number, level: number, internal: number, width: number, height: number, depth: number, format: number, type: number, pixels: Uint8Array | null): void {
		this.risk();
		this.gl.texImage3D(target, level, internal, width, height, depth, 0, format, type, this.texels(type, pixels));
	}

	/** WebGL wants an array of the type of the texels. */
	private texels(type: number, bytes: Uint8Array | null): ArrayBufferView | null {
		if (!bytes) return null;
		const { buffer, byteOffset, byteLength } = bytes;
		switch (type) {
			case this.gl.HALF_FLOAT:
			case this.gl.UNSIGNED_SHORT: return new Uint16Array(buffer, byteOffset, byteLength / 2);
			case this.gl.UNSIGNED_INT: return new Uint32Array(buffer, byteOffset, byteLength / 4);
			case this.gl.FLOAT: return new Float32Array(buffer, byteOffset, byteLength / 4);
			case this.gl.BYTE: return new Int8Array(buffer, byteOffset, byteLength);
			default: return bytes;
		}
	}

	createSampler(): number { this.risk(); return this.samplers.add(this.gl.createSampler()); }
	deleteSampler(sampler: number): void { this.gl.deleteSampler(this.samplers.remove(sampler)); }
	samplerParameteri(sampler: number, name: number, value: number): void { this.gl.samplerParameteri(this.samplers.need(sampler), name, value); }
	bindSampler(unit: number, sampler: number): void { this.gl.bindSampler(unit, this.samplers.get(sampler)); }

	// Framebuffers

	clearBufferfv(buffer: number, location: number, values: Float32Array, from: number): void { this.hasDrawn = true; if (!this.leavesOut()) this.gl.clearBufferfv(buffer, location, values, from); }
	clearBufferuiv(buffer: number, location: number, values: Int32Array, from: number): void { this.hasDrawn = true; if (!this.leavesOut()) this.gl.clearBufferuiv(buffer, location, new Uint32Array(values.subarray(from))); }

	blitFramebuffer(left: number, bottom: number, right: number, top: number, toLeft: number, toBottom: number, toRight: number, toTop: number, mask: number, filter: number): void {
		this.hasDrawn = true;
		this.gl.blitFramebuffer(left, bottom, right, top, toLeft, toBottom, toRight, toTop, mask, filter);
	}

	createFramebuffer(): number { return this.framebuffers.add(this.gl.createFramebuffer()); }
	deleteFramebuffer(framebuffer: number): void { this.gl.deleteFramebuffer(this.framebuffers.remove(framebuffer)); }
	bindFramebuffer(target: number, framebuffer: number): void { this.gl.bindFramebuffer(target, this.framebuffers.get(framebuffer)); }
	checkFramebufferStatus(target: number): number { return this.gl.checkFramebufferStatus(target); }

	framebufferTexture2D(target: number, attachment: number, kind: number, texture: number, level: number): void {
		this.gl.framebufferTexture2D(target, attachment, kind, this.textures.get(texture), level);
	}

	// Programs

	createShader(type: number): number {
		const handle = this.gl.createShader(type);
		return handle ? this.shaders.add({ handle, type, text: '', isLifted: false, program: null }) : 0;
	}

	shaderSource(shader: number, text: string): void { this.shaders.need(shader).text = text; }

	compileShader(name: number): void {
		const { gl } = this;
		const shader = this.shaders.need(name);
		const text = withoutExternal(shader.text);
		gl.shaderSource(shader.handle, text);
		gl.compileShader(shader.handle);
	}

	/** A fragment shader of 1.00 that was refused is tried as 3.00, and the program that has it already is linked again. */
	private lift(shader: Shader): void {
		const { gl } = this;
		const text = withoutExternal(shader.text);
		if (shader.type !== gl.FRAGMENT_SHADER || shader.isLifted || /^\s*#\s*version\s+300\b/m.test(text)) return;
		shader.isLifted = this.compiles(shader, liftFragment(text));
		// What is told is what is wrong with the author's own text.
		if (!shader.isLifted) this.compiles(shader, text);
		else if (shader.program) this.link(shader.program);
	}

	private compiles({ handle }: Shader, text: string): boolean {
		this.gl.shaderSource(handle, text);
		this.gl.compileShader(handle);
		return Boolean(this.gl.getShaderParameter(handle, this.gl.COMPILE_STATUS));
	}

	/** To ask whether it compiled is to wait for it. */
	getShaderParameter(name: number, what: number): number {
		const { gl } = this;
		const shader = this.shaders.need(name);
		if (what === gl.COMPILE_STATUS && !gl.getShaderParameter(shader.handle, what)) this.lift(shader);
		return Number(gl.getShaderParameter(shader.handle, what));
	}

	getShaderInfoLog(shader: number): string { return plain(this.gl.getShaderInfoLog(this.shaders.need(shader).handle)); }
	deleteShader(shader: number): void { this.gl.deleteShader(this.shaders.remove(shader)?.handle ?? null); }

	createProgram(): number { return this.programs.add({ handle: this.gl.createProgram(), vertex: null, fragment: null, uniforms: [] }); }

	attachShader(program: number, name: number): void {
		const to = this.programs.need(program);
		const shader = this.shaders.need(name);
		if (shader.type === this.gl.VERTEX_SHADER) to.vertex = shader;
		else to.fragment = shader;
		shader.program = to;
		this.gl.attachShader(to.handle, shader.handle);
	}

	bindAttribLocation(program: number, location: number, name: string): void { this.gl.bindAttribLocation(this.programs.need(program).handle, location, name); }

	linkProgram(name: number): void { this.link(this.programs.need(name)); }

	private link(program: Program): void {
		const { handle, vertex, fragment } = program;
		// Both have to be of one version.
		if (vertex && fragment?.isLifted) this.compiles(vertex, liftVertex(vertex.text));
		this.gl.linkProgram(handle);
		program.uniforms = null;
	}

	private uniformsOf(program: Program): WebGLActiveInfo[] {
		if (program.uniforms) return program.uniforms;
		const { gl } = this;
		const { handle } = program;
		const count = Number(gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS));
		program.uniforms = Array.from({ length: count }, (_, index) => gl.getActiveUniform(handle, index)).filter(uniform => uniform !== null);
		return program.uniforms;
	}

	getProgramParameter(program: number, name: number): number { return Number(this.gl.getProgramParameter(this.programs.need(program).handle, name)); }
	getProgramInfoLog(program: number): string { return plain(this.gl.getProgramInfoLog(this.programs.need(program).handle)); }
	deleteProgram(program: number): void { this.gl.deleteProgram(this.programs.remove(program)?.handle ?? null); }
	useProgram(program: number): void {
		this.used = this.programs.get(program)?.handle ?? null;
		this.gl.useProgram(this.used);
	}

	getUniformName(program: number, index: number): string { return this.uniform(program, index).name; }
	getUniformSize(program: number, index: number): number { return this.uniform(program, index).size; }

	getUniformType(program: number, index: number): number {
		const { name, type } = this.uniform(program, index);
		const externals = this.programs.need(program).fragment?.text.matchAll(EXTERNAL_SAMPLER) ?? [];
		return [...externals].some(([, , external]) => external === name) ? SAMPLER_EXTERNAL : type;
	}

	private uniform(program: number, index: number): WebGLActiveInfo {
		const uniform = this.uniformsOf(this.programs.need(program))[index];
		if (!uniform) throw new Error(`there is no uniform ${index}`);
		return uniform;
	}

	getUniformLocation(program: number, name: string): number {
		const location = this.gl.getUniformLocation(this.programs.need(program).handle, name);
		return location ? this.locations.push(location) - 1 : -1;
	}

	private at(location: number): WebGLUniformLocation | null { return this.locations[location] ?? null; }

	scissor(x: number, y: number, width: number, height: number): void { this.gl.scissor(x, y, width, height); }
	uniform2i(location: number, x: number, y: number): void { this.gl.uniform2i(this.at(location), x, y); }
	uniform1i(location: number, value: number): void { this.gl.uniform1i(this.at(location), value); }
	uniform1f(location: number, value: number): void { this.gl.uniform1f(this.at(location), value); }
	uniform1ui(location: number, value: number): void { this.gl.uniform1ui(this.at(location), value); }
	drawBuffers(count: number, buffers: Int32Array, from: number): void { this.gl.drawBuffers([...buffers.subarray(from, from + count)]); }
	uniform1iv(location: number, count: number, values: Int32Array, from: number): void { this.gl.uniform1iv(this.at(location), values, from, count); }
	uniform2fv(location: number, count: number, values: Float32Array, from: number): void { this.gl.uniform2fv(this.at(location), values, from, count * 2); }
	uniform3fv(location: number, count: number, values: Float32Array, from: number): void { this.gl.uniform3fv(this.at(location), values, from, count * 3); }
	uniform4fv(location: number, count: number, values: Float32Array, from: number): void { this.gl.uniform4fv(this.at(location), values, from, count * 4); }
	uniformMatrix2fv(location: number, count: number, transpose: boolean, values: Float32Array, from: number): void { this.gl.uniformMatrix2fv(this.at(location), transpose, values, from, count * 4); }
	uniformMatrix3fv(location: number, count: number, transpose: boolean, values: Float32Array, from: number): void { this.gl.uniformMatrix3fv(this.at(location), transpose, values, from, count * 9); }
}

/** ANGLE ends a log with a zero. */
const plain = (log: string | null): string => (log ?? '').replace(/\0/g, '');
