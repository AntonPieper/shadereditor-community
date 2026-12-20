// Handing a value to a uniform, by the uniform's own type.
import type { Uniform } from './program.ts';
import { valueOf, type Reading } from './values.ts';

/** How many numbers a type takes, for the types the app sets. */
function componentsOf(gl: WebGL2RenderingContext, type: GLenum): number | undefined {
	switch (type) {
		case gl.FLOAT:
		case gl.INT:
		case gl.UNSIGNED_INT: return 1;
		case gl.FLOAT_VEC2: return 2;
		case gl.FLOAT_VEC3: return 3;
		case gl.FLOAT_VEC4:
		case gl.FLOAT_MAT2: return 4;
		case gl.FLOAT_MAT3: return 9;
	}
	return undefined;
}

/** Cut to a length, or filled up with zeros. */
const fitted = (values: number[], length: number): number[] => Array.from({ length }, (_, i) => values[i] ?? 0);

/** Give a uniform of the program in use its value, if the app has one of its name. */
export function setUniform(gl: WebGL2RenderingContext, { name, type, length, location }: Uniform, reading: Reading): void {
	const components = componentsOf(gl, type);
	const value = components && valueOf(name, reading, components);
	if (!value) return;
	const values = fitted(value, components * length);
	switch (type) {
		case gl.FLOAT: return gl.uniform1fv(location, values);
		case gl.FLOAT_VEC2: return gl.uniform2fv(location, values);
		case gl.FLOAT_VEC3: return gl.uniform3fv(location, values);
		case gl.FLOAT_VEC4: return gl.uniform4fv(location, values);
		case gl.INT: return gl.uniform1iv(location, values.map(Math.round));
		case gl.UNSIGNED_INT: return gl.uniform1uiv(location, values.map(Math.round));
		case gl.FLOAT_MAT2: return gl.uniformMatrix2fv(location, false, values);
		case gl.FLOAT_MAT3: return gl.uniformMatrix3fv(location, false, values);
	}
}
