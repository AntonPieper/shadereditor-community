// How the site's OpenGL draws a program for the first time (gallery/gl.ts), on a driver that only writes down what it
// is asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Gl } from '../gallery/gl.ts';

function fake(isTried?: () => boolean) {
	const calls: string[] = [];
	let isCut = false;
	let fences = 0;
	const driver = {
		SCISSOR_TEST: 1,
		getExtension: () => null,
		createProgram: () => ({}),
		useProgram: () => { },
		scissor: () => { },
		enable: () => { isCut = true; },
		disable: () => { isCut = false; },
		clearBufferuiv: () => { calls.push('clear'); },
		drawArrays: () => { calls.push(isCut ? 'build' : 'draw'); },
		beginTransformFeedback: () => { },
		endTransformFeedback: () => { },
		fenceSync: () => { calls.push('fence'); return ++fences; },
		deleteSync: () => { },
	};
	const gl = new Gl(driver as unknown as WebGL2RenderingContext, isTried);
	const programs = [gl.createProgram(), gl.createProgram()] as const;
	const draw = (program: number): string[] => {
		calls.length = 0;
		gl.useProgram(program);
		gl.drawArrays(4, 0, 3);
		return [...calls];
	};
	return { gl, programs, draw, calls };
}

test('a program first drawn while the shader runs is built into no pixel, and then drawn', () => {
	const { gl, programs: [first, later], draw, calls } = fake(() => false);
	assert.deepEqual(draw(first), ['build', 'fence', 'draw']);
	// Later in that frame: a running shader's clears are made, so that no old texels stay.
	calls.length = 0;
	gl.clearBufferuiv(0, 0, new Int32Array(4), 0);
	assert.deepEqual(calls, ['clear']);
	assert.notEqual(gl.takeBuilding(), null);
	assert.deepEqual(draw(first), ['draw']);
	assert.equal(gl.takeBuilding(), null);
	// A pass that runs only on a touch.
	assert.deepEqual(draw(later), ['build', 'fence', 'draw']);
	assert.notEqual(gl.takeBuilding(), null);
});

test('while the shader is only tried, a frame that builds draws nothing else, and clears nothing for it', () => {
	const { gl, programs: [first, second], draw, calls } = fake(() => true);
	const clear = (): string[] => {
		calls.length = 0;
		gl.clearBufferuiv(0, 0, new Int32Array(4), 0);
		return [...calls];
	};
	assert.deepEqual(clear(), ['clear']);
	assert.deepEqual(draw(first), ['build', 'fence']);
	assert.deepEqual(clear(), []);
	assert.deepEqual(draw(first), []);
	assert.deepEqual(draw(second), ['build', 'fence']);
	gl.takeBuilding();
	assert.deepEqual(clear(), ['clear']);
	assert.deepEqual(draw(first), ['draw']);
});

test('a capture is made once, and its program is built with it', () => {
	const { gl, programs: [first], draw } = fake(() => true);
	gl.beginTransformFeedback(0);
	assert.deepEqual(draw(first), ['draw', 'fence']);
});

test('where no frame is timed, as in the build, nothing is added', () => {
	const { gl, programs: [first], draw } = fake();
	assert.deepEqual(draw(first), ['draw']);
	assert.equal(gl.takeBuilding(), null);
});
