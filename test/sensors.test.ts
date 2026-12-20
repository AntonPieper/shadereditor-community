// The phone's sensors in the page: what a shader that reads them is given, and that nothing is left open after it.
// Chrome's own emulation stands for the phone: its sensor overrides, and fake devices for the camera and the
// microphone. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { serve, Tab, type TabOptions } from './browser.ts';
import { Bench, good, MIT, readme, skip, tmp, withPages, World, type Files } from './helpers.ts';

const SHADERS: Files = {
	LICENSE: MIT,
	'README.md': readme([['Mine', ['Plain', 'Motion', 'Turn', 'Camera', 'Sound', 'System'].map(name => [name, `${name}.frag`] as [string, string])]]),
	'Plain.frag': good(1),
	'Motion.frag': `precision mediump float;
uniform vec3 gravity; uniform vec3 linear; uniform vec3 gyroscope; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time + gravity.x + linear.x + gyroscope.y + gravity.z), 1.0); }
`,
	'Turn.frag': `precision mediump float;
uniform mat3 rotationMatrix; uniform vec3 orientation; uniform vec3 rotationVector; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time + rotationMatrix[0].x + orientation.x + rotationVector.y), 1.0); }
`,
	'Camera.frag': `precision mediump float;
uniform vec2 resolution; uniform vec2 cameraAddent; uniform mat2 cameraOrientation; uniform sampler2D cameraBack;
void main() { gl_FragColor = vec4(texture2D(cameraBack, cameraAddent + gl_FragCoord.xy / resolution * cameraOrientation).rgb, 1.0); }
`,
	'Sound.frag': `precision mediump float;
uniform float micAmplitude; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time) + micAmplitude, 1.0); }
`,
	'System.frag': `precision mediump float;
uniform float battery; uniform int powerConnected; uniform int nightMode; uniform float startRandom; uniform float frameRate; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time) * battery * float(powerConnected + nightMode) * startRandom * frameRate / 100.0, 1.0); }
`,
};

/** In the page: what a shader was given (`given`), what is open (`streams`, `audios`, `listening`), and the answers of iOS (`asked`). */
const KEEP = `window.given = [];
window.streams = [];
window.audios = [];
window.listening = {};
window.asked = [];
{
	const gl = WebGL2RenderingContext.prototype;
	const names = new WeakMap();
	const { getUniformLocation } = gl;
	gl.getUniformLocation = function (program, name) {
		const location = getUniformLocation.call(this, program, name);
		if (location) names.set(location, name);
		return location;
	};
	for (const setter of ['uniform1fv', 'uniform1iv', 'uniform2fv', 'uniform3fv', 'uniformMatrix2fv', 'uniformMatrix3fv']) {
		const set = gl[setter];
		gl[setter] = function (location, ...args) {
			given.push([names.get(location), [...args.at(-1)]]);
			set.call(this, location, ...args);
		};
	}
	const MEDIA = new Set(['devicemotion', 'deviceorientation', 'deviceorientationabsolute', 'levelchange', 'chargingchange']);
	for (const [method, step] of [['addEventListener', 1], ['removeEventListener', -1]]) {
		const original = EventTarget.prototype[method];
		EventTarget.prototype[method] = function (type, ...rest) {
			if (MEDIA.has(type)) listening[type] = (listening[type] ?? 0) + step;
			return original.call(this, type, ...rest);
		};
	}
	const { mediaDevices } = navigator;
	if (mediaDevices) {
		const get = mediaDevices.getUserMedia.bind(mediaDevices);
		mediaDevices.getUserMedia = async constraints => {
			const stream = await get(constraints);
			streams.push(stream);
			return stream;
		};
	}
	const Audio = window.AudioContext;
	window.AudioContext = class extends Audio {
		constructor(...args) {
			super(...args);
			audios.push(this);
		}
	};
}`;

/** iOS: the page may read the motion once it has asked, and `answer(...)` is the person's answer. */
const ASKS = `{
	Object.defineProperty(DeviceOrientationEvent.prototype, 'webkitCompassHeading', { get: () => null });
	const answers = [];
	DeviceMotionEvent.requestPermission = () => new Promise(resolve => { answers.push(resolve); asked.push(true); });
	window.answer = value => answers.shift()(value);
}`;

/** Chrome's fake camera and microphone, which the person is taken to have allowed. */
const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

const latest = (tab: Tab, name: string) => tab.evaluate<number[] | undefined>(`given.findLast(([name]) => name === '${name}')?.[1]`);

/** Frames, until `done`: what a sensor says comes in its own time, and the test's time stops. */
async function until(tab: Tab, done: () => Promise<boolean>): Promise<void> {
	while (!await done()) await tab.frame(16);
}

async function sense(tab: Tab, type: string, reading: object): Promise<void> {
	await tab.call('Emulation.setSensorOverrideEnabled', { enabled: true, type });
	await tab.call('Emulation.setSensorOverrideReadings', { type, reading });
}

const xyz = (x: number, y: number, z: number) => ({ xyz: { x, y, z } });
const hide = (tab: Tab, isHidden: boolean) => tab.evaluate(`
	Object.defineProperty(document, 'hidden', { configurable: true, value: ${isHidden} });
	void document.dispatchEvent(new Event('visibilitychange'));
`);
const isOpen = (tab: Tab) => tab.evaluate<boolean>(`streams.some(stream => stream.getTracks().some(track => track.readyState === 'live'))`);

test('the phone\'s sensors in the page', { skip, timeout: 240_000 }, async t => {
	const world = new World();
	world.commit('anna/s', SHADERS);
	const run = await new Bench([['anna', 'https://git.test/anna/s']]).run();
	assert.deepEqual(run.refused, []);
	const site = withPages(run.out);

	async function visit(shader: string, options: TabOptions, during: (tab: Tab, asked: string[]) => Promise<void>): Promise<void> {
		const server = await serve(site);
		try {
			const tab = await Tab.open(server.url, `shaders/anna/${shader}/`, { before: KEEP, ...options, ...options.before && { before: KEEP + options.before } });
			try {
				await tab.shown();
				await during(tab, server.asked);
				assert.deepEqual(await tab.evaluate('broken'), []);
			} finally {
				tab.close();
			}
		} finally {
			await server.close();
		}
	}
	const press = async (tab: Tab): Promise<void> => {
		await tab.tap('.run');
		assert.equal(await tab.running(), true);
	};
	const stop = async (tab: Tab): Promise<void> => {
		await tab.tap('.stop');
		await tab.until(`document.querySelector('.stage').dataset.state === 'still'`);
	};

	await t.test('a shader that reads none of it loads none of it, and listens to nothing', () => visit('Plain', {}, async (tab, asked) => {
		await press(tab);
		await tab.frame(16);
		assert.deepEqual(asked.filter(rel => rel.includes('sources/')), []);
		assert.equal(await tab.evaluate(`Object.values(listening).every(count => count === 0)`), true);
		assert.equal(await tab.evaluate('asked.length'), 0);
	}));

	await t.test('motion: gravity, linear and gyroscope arrive, and the listener is gone after the end', () => visit('Motion', {}, async (tab, asked) => {
		await sense(tab, 'accelerometer', xyz(1, 2, 12));
		await sense(tab, 'linear-acceleration', xyz(1, 2, 3));
		await sense(tab, 'gyroscope', xyz(0.5, 0.25, 1));
		await press(tab);
		await until(tab, async () => (await latest(tab, 'linear'))?.[2] === 3);
		const [x = NaN, y = NaN, z = NaN] = (await latest(tab, 'gravity')) ?? [];
		assert.ok(Math.abs(x) < 1e-5 && Math.abs(y) < 1e-5 && Math.abs(z - 9) < 1e-5, `${x}, ${y}, ${z}: the felt acceleration less the linear one`);
		await until(tab, async () => (await latest(tab, 'gyroscope'))?.join() !== '0,0,0' && (await latest(tab, 'gyroscope'))?.join() !== '1,1,1');
		const spin = (await latest(tab, 'gyroscope')) ?? [];
		assert.ok(Math.abs(Math.hypot(...spin) - Math.sqrt(3)) < 1e-4, `${spin.join()}: the vector the app turns keeps its length`);
		assert.ok(asked.includes('engine/sources/motion.js') && !asked.includes('engine/sources/camera.js'));
		assert.equal(await tab.evaluate('listening.devicemotion'), 1);
		await stop(tab);
		assert.equal(await tab.evaluate('listening.devicemotion'), 0);
	}));

	await t.test('motion with a plain orientation event: gravity and the gyroscope are of how the phone lies, whatever the accelerometer says', () => visit('Motion', {}, async tab => {
		await sense(tab, 'accelerometer', xyz(0, 0, 12));
		await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
		await sense(tab, 'relative-orientation', { quaternion: { x: 0, y: 0, z: 0, w: 1 } });
		await press(tab);
		await until(tab, async () => Math.abs(((await latest(tab, 'gravity'))?.[2] ?? 0) - 9.80665) < 1e-3);
		assert.deepEqual(await latest(tab, 'gyroscope'), [1, 1, 1], 'at the start');
		// A quarter turn about the screen's axis: the vector turns with the phone, and no time has been added up.
		const half = Math.SQRT1_2;
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'relative-orientation', reading: { quaternion: { x: 0, y: 0, z: half, w: half } } });
		await until(tab, async () => Math.abs(((await latest(tab, 'gravity'))?.[2] ?? 0) - 9.80665) < 1e-3 && (await latest(tab, 'gyroscope'))?.join() !== '1,1,1');
		const [x = NaN, y = NaN, z = NaN] = (await latest(tab, 'gyroscope')) ?? [];
		assert.ok(Math.abs(Math.abs(x) - 1) < 1e-2 && Math.abs(Math.abs(y) - 1) < 1e-2 && x * y < 0 && Math.abs(z - 1) < 1e-2, `${x}, ${y}, ${z}`);
		await stop(tab);
		assert.equal(await tab.evaluate('listening.deviceorientation'), 0);
	}));

	await t.test('motion that the browser does not give: the shader runs at once with the stand-in', () => visit('Motion', {}, async tab => {
		await press(tab);
		for (let frame = 0; frame < 20; frame++) await tab.frame(16);
		assert.deepEqual((await latest(tab, 'linear'))?.join(), '0,0,0');
		assert.equal((await latest(tab, 'gravity'))?.[1], 6.9);
	}));

	await t.test('iOS: asked inside the tap, never before and not for another; the shader runs while it waits; a "no" leaves the stand-in', async () => {
		await visit('Motion', { before: ASKS }, async tab => {
			await sense(tab, 'accelerometer', xyz(0, 0, 9.81));
			await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
			assert.equal(await tab.evaluate('asked.length'), 0, 'not before Run');
			await tab.tap('.run');
			assert.equal(await tab.evaluate('asked.length'), 1, 'in the tap');
			assert.equal(await tab.running(), true, 'with no answer yet');
			for (let frame = 0; frame < 20; frame++) await tab.frame(16);
			assert.equal(await tab.evaluate('listening.devicemotion ?? 0'), 0, 'nothing listens before the answer');
			await tab.evaluate(`answer('granted')`);
			await until(tab, async () => (await latest(tab, 'gravity'))?.[2] !== 6.9);
			const [, , z = 0] = (await latest(tab, 'gravity')) ?? [];
			assert.ok(Math.abs(z + 9.81) < 0.05, `${z}: the opposite sign, as WebKit has it`);
		});
		await visit('Motion', { before: ASKS }, async tab => {
			await sense(tab, 'accelerometer', xyz(0, 0, 9.81));
			await tab.tap('.run');
			await tab.evaluate(`answer('denied')`);
			assert.equal(await tab.running(), true);
			for (let frame = 0; frame < 20; frame++) await tab.frame(16);
			assert.equal((await latest(tab, 'gravity'))?.[1], 6.9);
			assert.equal(await tab.evaluate('listening.devicemotion ?? 0'), 0);
		});
		await visit('Plain', { before: ASKS }, async tab => {
			await press(tab);
			assert.equal(await tab.evaluate('asked.length'), 0, 'a shader that does not read the motion is not asking');
		});
	});

	await t.test('orientation: the matrix, the angles and the vector follow the phone, and the screen when it is turned', async () => {
		const east = { quaternion: { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } };
		for (const angle of [0, 90]) await visit('Turn', { angle }, async tab => {
			await sense(tab, 'absolute-orientation', east);
			await press(tab);
			await until(tab, async () => (await latest(tab, 'rotationVector'))?.some(value => Math.abs(value) > 0.1) ?? false);
			const [azimuth = NaN, pitch = NaN, roll = NaN] = (await latest(tab, 'orientation')) ?? [];
			// The top of the phone points east; a screen turned a quarter has its top where the phone's right side points.
			const expected = angle === 0 ? Math.PI / 2 : Math.PI;
			assert.ok(Math.abs(Math.abs(azimuth) - expected) < 1e-3 && Math.abs(pitch) < 1e-3 && Math.abs(roll) < 1e-3, `${angle}: ${azimuth}, ${pitch}, ${roll}`);
			const [x = NaN, y = NaN, z = NaN] = (await latest(tab, 'rotationVector')) ?? [];
			assert.ok(Math.abs(x) < 1e-3 && Math.abs(y) < 1e-3 && Math.abs(Math.abs(z) - Math.SQRT1_2) < 1e-3, `${x}, ${y}, ${z}`);
			await stop(tab);
			assert.equal(await tab.evaluate('listening.deviceorientationabsolute'), 0);
		});
	});

	await t.test('the camera: its picture, cropped and not stretched; closed at the end, and while the page is hidden', () => visit('Camera', { flags: FAKE, width: 412, height: 500 }, async tab => {
		await press(tab);
		await until(tab, async () => await tab.evaluate<boolean>('streams.length > 0'));
		const { width = 0, height = 0 } = await tab.evaluate<{ width: number; height: number }>('streams[0].getVideoTracks()[0].getSettings()');
		const [surfaceWidth, surfaceHeight] = await tab.evaluate<[number, number]>(`[document.querySelector('canvas').width, document.querySelector('canvas').height]`);
		// Camera pixels to one of the surface: the same across and up, whatever the picture and the surface are.
		const stretch = async (): Promise<number> => {
			const [x = 0, , , y = 0] = (await latest(tab, 'cameraOrientation')) ?? [];
			return (x * width / surfaceWidth) / (y * height / surfaceHeight);
		};
		await until(tab, async () => Math.abs(await stretch() - 1) < 1e-6);
		assert.notEqual(width / height, 480 / 640, 'the live picture and not the drawn one');
		assert.equal(await isOpen(tab), true);
		await hide(tab, true);
		assert.equal(await isOpen(tab), false, 'hidden: the camera rests');
		await hide(tab, false);
		await until(tab, () => isOpen(tab));
		await stop(tab);
		assert.equal(await isOpen(tab), false, 'after the end: no camera light');
	}));

	await t.test('a camera that is refused, or never answers: the drawn face, and the shader runs at once', async () => {
		await visit('Camera', {}, async tab => {
			await press(tab);
			const [x = 0, , , y = 0] = (await latest(tab, 'cameraOrientation')) ?? [];
			assert.ok(x > 0 && y > 0);
			assert.equal(await tab.evaluate('streams.length'), 0);
		});
		await visit('Camera', { before: `navigator.mediaDevices.getUserMedia = () => new Promise(() => {});` }, async tab => {
			await press(tab);
			for (let frame = 0; frame < 10; frame++) await tab.frame(16);
			await stop(tab);
		});
	});

	await t.test('the microphone: the size of the sound, and nothing open after the end or while the page is hidden', async () => {
		// A square wave of half the full height: the mean size of a sample is 0.5.
		const rate = 44100;
		const wav = Buffer.alloc(44 + 4 * rate);
		wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
		wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(4 * rate, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
		wav.write('data', 36); wav.writeUInt32LE(4 * rate, 40);
		for (let i = 0; i < rate; i++) for (const channel of [0, 1]) wav.writeInt16LE(i % 100 < 50 ? 16384 : -16384, 44 + 4 * i + 2 * channel);
		const file = path.join(tmp('community-sound-'), 'half.wav');
		fs.writeFileSync(file, wav);
		await visit('Sound', { flags: [...FAKE, `--use-file-for-fake-audio-capture=${file}`, '--disable-features=AudioServiceSandbox', '--autoplay-policy=no-user-gesture-required'] }, async tab => {
			await press(tab);
			await until(tab, async () => ((await latest(tab, 'micAmplitude'))?.[0] ?? 0) > 0.4);
			const [amplitude = 0] = (await latest(tab, 'micAmplitude')) ?? [];
			assert.ok(Math.abs(amplitude - 0.5) < 0.1, `${amplitude}`);
			await hide(tab, true);
			assert.equal(await isOpen(tab), false, 'hidden: the microphone rests');
			await hide(tab, false);
			await until(tab, () => isOpen(tab));
			await stop(tab);
			assert.equal(await isOpen(tab), false, 'after the end: no microphone');
			await until(tab, () => tab.evaluate<boolean>(`audios.every(audio => audio.state === 'closed')`));
		});
	});

	await t.test('a camera or microphone that opens but cannot be used is let go of', async () => {
		await visit('Camera', { flags: FAKE, before: `HTMLMediaElement.prototype.play = () => Promise.reject(new Error('no'));` }, async tab => {
			await press(tab);
			await until(tab, async () => await tab.evaluate<boolean>('streams.length > 0'));
			await until(tab, async () => !await isOpen(tab));
		});
		await visit('Sound', { flags: FAKE, before: `AudioContext.prototype.resume = () => Promise.reject(new Error('no'));` }, async tab => {
			await press(tab);
			await until(tab, async () => await tab.evaluate<boolean>('streams.length > 0'));
			await until(tab, async () => !await isOpen(tab) && await tab.evaluate<boolean>(`audios.every(audio => audio.state === 'closed')`));
		});
	});

	await t.test('the battery, the night, a random number and the frame rate', async () => {
		for (const dark of [false, true]) await visit('System', { dark }, async tab => {
			await press(tab);
			await until(tab, async () => (await latest(tab, 'battery'))?.[0] !== 0.699999988079071);
			// Chrome on a computer without a battery says full, and charging.
			assert.deepEqual([await latest(tab, 'battery'), await latest(tab, 'powerConnected')], [[1], [1]]);
			await until(tab, async () => (await latest(tab, 'nightMode'))?.[0] === (dark ? 1 : 0));
			const random = (await latest(tab, 'startRandom'))?.[0] ?? NaN;
			assert.ok(random >= 0 && random < 1 && random !== 0.314, `${random}`);
			for (let frame = 0; frame < 60; frame++) await tab.frame(20);
			const [rate = 0] = (await latest(tab, 'frameRate')) ?? [];
			assert.ok(Math.abs(rate - 50) < 1, `${rate} frames a second, with a frame every 20 ms`);
			await stop(tab);
			assert.equal(await tab.evaluate('Object.values(listening).every(count => count === 0)'), true);
		});
	});
});
