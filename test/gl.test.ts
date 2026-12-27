// A shader of GLSL ES 1.00 that the browser refuses is tried as 3.00, whenever the app asks how it went: at once, or
// only once its program is made, where the browser says when that is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Gl } from '../gallery/gl.ts';

const VERTEX = 0x8B31, FRAGMENT = 0x8B30, COMPILE_STATUS = 0x8B81, LINK_STATUS = 0x8B82;
const vertexText = 'attribute vec2 position;\nvoid main() { gl_Position = vec4(position, 0.0, 1.0); }\n';
/** WebGL holds 1.00 to loops it can count. */
const loop = 'precision mediump float;\nvoid main() { while (true) break; gl_FragColor = vec4(1.0); }\n';

interface Shader { text: string; isCompiled: boolean }
interface Program { shaders: Shader[]; isLinked: boolean }

/** Of WebGL, what makes a program: both shaders have to compile, and be of one version. */
function browser(): Gl {
	const is300 = ({ text }: Shader): boolean => text.startsWith('#version 300 es');
	return new Gl({
		VERTEX_SHADER: VERTEX, FRAGMENT_SHADER: FRAGMENT, COMPILE_STATUS, LINK_STATUS,
		getExtension: () => null,
		createShader: () => ({ text: '', isCompiled: false }),
		shaderSource(shader: Shader, text: string) { shader.text = text; },
		compileShader(shader: Shader) { shader.isCompiled = !shader.text.includes('wrong') && (is300(shader) || !shader.text.includes('while')); },
		getShaderParameter: (shader: Shader) => shader.isCompiled,
		getShaderInfoLog: (shader: Shader) => is300(shader) ? 'of 3.00' : 'of 1.00',
		createProgram: () => ({ shaders: [], isLinked: false }),
		attachShader(program: Program, shader: Shader) { program.shaders.push(shader); },
		linkProgram(program: Program) { const [a, b] = program.shaders; program.isLinked = Boolean(a?.isCompiled && b?.isCompiled && is300(a) === is300(b)); },
		getProgramParameter: (program: Program) => program.isLinked,
	} as unknown as WebGL2RenderingContext);
}

function compiled(gl: Gl, type: number, text: string): number {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, text);
	gl.compileShader(shader);
	return shader;
}

function linked(gl: Gl, vertex: number, fragment: number): number {
	const program = gl.createProgram();
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	gl.linkProgram(program);
	return program;
}

test('asked at once, before there is a program', () => {
	const gl = browser();
	const vertex = compiled(gl, VERTEX, vertexText), fragment = compiled(gl, FRAGMENT, loop);
	assert.equal(gl.getShaderParameter(vertex, COMPILE_STATUS), 1);
	assert.equal(gl.getShaderParameter(fragment, COMPILE_STATUS), 1);
	assert.equal(gl.getProgramParameter(linked(gl, vertex, fragment), LINK_STATUS), 1);
});

test('asked once its program is linked', () => {
	const gl = browser();
	const vertex = compiled(gl, VERTEX, vertexText), fragment = compiled(gl, FRAGMENT, loop);
	const program = linked(gl, vertex, fragment);
	assert.equal(gl.getShaderParameter(vertex, COMPILE_STATUS), 1);
	assert.equal(gl.getShaderParameter(fragment, COMPILE_STATUS), 1);
	assert.equal(gl.getProgramParameter(program, LINK_STATUS), 1);
});

test('what is told is what is wrong with the author\'s own text', () => {
	const gl = browser();
	const fragment = compiled(gl, FRAGMENT, `wrong ${loop}`);
	assert.equal(gl.getShaderParameter(fragment, COMPILE_STATUS), 0);
	assert.equal(gl.getShaderInfoLog(fragment), 'of 1.00');
});
