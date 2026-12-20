// A pass compiled for the GPU, and the uniforms that are left in it.
import type { Pass } from '../../format/run.ts';

/** One triangle that covers the target, in both languages. */
const VERTEX_ES1 = 'attribute vec2 corner; void main() { gl_Position = vec4(corner, 0.0, 1.0); }';
const VERTEX_ES3 = `#version 300 es
void main() {
	vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
	gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The same triangle as numbers, for VERTEX_ES1, at this attribute. */
const CORNERS = new Float32Array([-1, -1, 3, -1, -1, 3]);
const CORNER_ATTRIBUTE = 0;

export interface Uniform {
	/** Without the [0] of an array. */
	name: string;
	/** As GL has it: gl.FLOAT_VEC2 and so on. */
	type: GLenum;
	/** How many elements an array has; 1 for anything else. */
	length: number;
	location: WebGLUniformLocation;
}

export interface Program {
	handle: WebGLProgram;
	uniforms: Uniform[];
}

/** The driver refuses a program; the message is its log. */
export class DriverRefusal extends Error { }

/** Let every program of a context draw the triangle. */
export function prepareTriangle(gl: WebGL2RenderingContext): void {
	gl.bindVertexArray(gl.createVertexArray());
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, CORNERS, gl.STATIC_DRAW);
	gl.enableVertexAttribArray(CORNER_ATTRIBUTE);
	gl.vertexAttribPointer(CORNER_ATTRIBUTE, 2, gl.FLOAT, false, 0, 0);
}

export const drawTriangle = (gl: WebGL2RenderingContext): void => gl.drawArrays(gl.TRIANGLES, 0, 3);

// Chrome holds GLSL ES 1.00 to the loop rules of its Appendix A (a loop's bound must be constant); the phone's
// driver, on a GLES 3 context, does not. Such a shader is compiled as 3.00 instead, which has no such rule.
const APPENDIX_A = /Loop index|loop condition|Index expression must be constant|for loop|cannot be compared with non-constant/i;

const toEs3 = (source: string): string => '#version 300 es\nout highp vec4 fragColor;\n' + source
	.replace(/^\s*#\s*version\s+100.*$/m, '')
	.replace(/\bgl_FragColor\b/g, 'fragColor')
	.replace(/\btexture(2D|Cube)Lod\b/g, 'textureLod')
	.replace(/\btexture2DProj\b/g, 'textureProj')
	.replace(/\btexture(2D|Cube)\b/g, 'texture');

/** Compile a pass. Throws a DriverRefusal. */
export function compilePass(gl: WebGL2RenderingContext, { source, es3 }: Pick<Pass, 'source' | 'es3'>): Program {
	try {
		return compileProgram(gl, source, es3);
	} catch (refusal) {
		if (es3 || !(refusal instanceof DriverRefusal) || !APPENDIX_A.test(refusal.message)) throw refusal;
		try {
			return compileProgram(gl, toEs3(source), true);
		} catch {
			throw refusal;   // what is wrong with the author's own code
		}
	}
}

function compileProgram(gl: WebGL2RenderingContext, source: string, es3: boolean): Program {
	const fragment = compileShader(gl, gl.FRAGMENT_SHADER, source);
	const vertex = compileShader(gl, gl.VERTEX_SHADER, es3 ? VERTEX_ES3 : VERTEX_ES1);
	const handle = gl.createProgram();
	gl.attachShader(handle, vertex);
	gl.attachShader(handle, fragment);
	if (!es3) gl.bindAttribLocation(handle, CORNER_ATTRIBUTE, 'corner');
	gl.linkProgram(handle);
	if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new DriverRefusal(gl.getProgramInfoLog(handle) ?? '');
	return { handle, uniforms: uniformsOf(gl, handle) };
}

function compileShader(gl: WebGL2RenderingContext, type: GLenum, source: string): WebGLShader {
	const shader = gl.createShader(type);
	if (!shader) throw new DriverRefusal('');
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new DriverRefusal(gl.getShaderInfoLog(shader) ?? '');
	return shader;
}

function uniformsOf(gl: WebGL2RenderingContext, program: WebGLProgram): Uniform[] {
	const uniforms: Uniform[] = [];
	const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
	for (let i = 0; i < count; i++) {
		const active = gl.getActiveUniform(program, i);
		// A member of a uniform block has no location.
		const location = active && gl.getUniformLocation(program, active.name);
		if (location) uniforms.push({ name: active.name.replace(/\[0\]$/, ''), type: active.type, length: active.size, location });
	}
	return uniforms;
}
