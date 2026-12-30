// The phone's sensors in the page: what a shader that reads them is given, and that nothing is left open after it.
// Chrome's own emulation stands for the phone: its sensor overrides, and fake devices for the camera and the
// microphone. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { APP_COMMIT, DIST } from '../build/app.ts';
import { KEEP_UNIFORMS, serve, Tab, type TabOptions } from './browser.ts';
import { Bench, good, MIT, readme, skip, tmp, withPages, World, type Files } from './helpers.ts';

const SHADERS: Files = {
	LICENSE: MIT,
	'README.md': readme([['Mine', ['Plain', 'Lists', 'Motion', 'Spin', 'Turn', 'Camera', 'Sound', 'Samples', 'Played', 'System', 'Tone', 'Vertex'].map(name => [name, `${name}.frag`] as [string, string])]]),
	'Plain.frag': good(1),
	'Lists.frag': `#version 300 es
precision highp float;
uniform vec4 rawAccelerometer[8];
uniform int rawAccelerometerCount;
uniform vec4 rawGyroscope[8];
uniform int rawGyroscopeCount;
uniform vec4 rawTouches[16];
uniform int rawTouchesCount;
out vec4 colour;
void main() {
	colour = vec4(fract(rawAccelerometer[0].xyz + rawGyroscope[0].xyz + rawTouches[0].xyz + float(rawAccelerometerCount + rawGyroscopeCount + rawTouchesCount)), 1.0);
}
`,
	'Motion.frag': `precision mediump float;
uniform vec3 gravity; uniform vec3 linear; uniform vec3 gyroscope; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time + gravity.x + linear.x + gyroscope.y + gravity.z), 1.0); }
`,
	// Both read the game rotation vector.
	'Spin.frag': `precision mediump float;
uniform vec3 gyroscope; uniform vec3 rotationVector; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time + gyroscope.x + rotationVector.z), 1.0); }
`,
	'Turn.frag': `precision mediump float;
uniform mat3 rotationMatrix; uniform vec3 orientation; uniform vec3 rotationVector; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time + rotationMatrix[0].x + orientation.x + rotationVector.y), 1.0); }
`,
	'Camera.frag': `#extension GL_OES_EGL_image_external : require
precision mediump float;
uniform vec2 resolution; uniform vec2 cameraAddent; uniform mat2 cameraOrientation; uniform samplerExternalOES cameraBack;
void main() { gl_FragColor = vec4(texture2D(cameraBack, cameraAddent + gl_FragCoord.xy / resolution * cameraOrientation).rgb, 1.0); }
`,
	'Sound.frag': `precision mediump float;
uniform float micAmplitude; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time) + micAmplitude, 1.0); }
`,
	// Bright where the microphone's samples are loud.
	'Samples.frag': `precision mediump float;
uniform vec2 resolution; uniform float time; uniform int soundRate;
uniform highp sampler2D rawMicrophone;
void main() { gl_FragColor = vec4(abs(texture2D(rawMicrophone, vec2(gl_FragCoord.x / resolution.x, 0.5)).rgb), 1.0) + vec4(0.0, 0.0, 0.2 * sin(time) + float(soundRate) * 1e-9 + gl_FragCoord.y / resolution.y * 0.1, 0.0); }
`,
	// Red is what the microphone's samples say, green what the playback's say.
	'Played.frag': `precision mediump float;
uniform vec2 resolution; uniform float time;
uniform highp sampler2D rawMicrophone;
uniform highp sampler2D rawPlayback;
void main() {
	vec2 at = vec2(gl_FragCoord.x / resolution.x, 0.5);
	gl_FragColor = vec4(abs(texture2D(rawMicrophone, at).r), abs(texture2D(rawPlayback, at).r), 0.2 * sin(time) + gl_FragCoord.y / resolution.y * 0.1, 1.0);
}
`,
	'System.frag': `precision mediump float;
uniform float battery; uniform int powerConnected; uniform int nightMode; uniform float startRandom; uniform float frameRate; uniform int locked; uniform int utcOffset; uniform vec4 covered; uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time) * battery * float(powerConnected + nightMode) * startRandom * frameRate / 100.0 + float(locked + utcOffset) * 1e-9 + covered.x, 1.0); }
`,
	// Has a sound of its own, which this page does not make.
	'Tone.frag': `#pragma se sound "tone.glsl.frag"
precision mediump float;
uniform vec2 resolution; uniform float time;
void main() { gl_FragColor = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time), 1.0); }
`,
	'tone.glsl.frag': 'precision mediump float;\nvoid main() { gl_FragColor = vec4(0.0); }\n',
	// Only its vertex shader reads the phone.
	'Vertex.frag': `#version 300 es
precision mediump float;
uniform vec2 resolution; uniform float time; out vec4 colour;
void main() { colour = vec4(gl_FragCoord.xy / resolution, 0.5 + 0.5 * sin(time), 1.0); }
`,
	'Vertex.vert': `#version 300 es
#pragma se draw points vertices=2000 blend=add
uniform vec3 gravity; uniform vec3 magnetic;
void main() {
	float i = float(gl_VertexID);
	gl_Position = vec4(fract(i * 0.618) * 2.0 - 1.0, fract(i * 0.381) * 2.0 - 1.0 + (gravity.x + magnetic.x) * 0.0001, 0.0, 1.0);
	gl_PointSize = 40.0;
}
`,
};

/** In the page: what is open (`streams`, `audios`, `listening`), and the answers of iOS (`asked`). */
const KEEP = `${KEEP_UNIFORMS}
window.streams = [];
window.audios = [];
window.listening = {};
window.asked = [];
window.sent = 0;
{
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
			sent++;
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

/** The browser asks, which `asked` counts, and the person says no. */
const REFUSES = `window.asked ??= []; { navigator.mediaDevices.getUserMedia = () => { asked.push(true); return Promise.reject(new DOMException('no', 'NotAllowedError')); }; }`;
/** The sentence beside the shader. */
const SAID = `document.querySelector('.about [role=status]').textContent`;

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

/** A sound file with a square wave of half the full height: the mean size of a sample is 0.5. */
function squareWave(): string {
	const rate = 44100;
	const wav = Buffer.alloc(44 + 4 * rate);
	wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
	wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(4 * rate, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
	wav.write('data', 36); wav.writeUInt32LE(4 * rate, 40);
	for (let i = 0; i < rate; i++) for (const channel of [0, 1]) wav.writeInt16LE(i % 100 < 50 ? 16384 : -16384, 44 + 4 * i + 2 * channel);
	const file = path.join(tmp('community-sound-'), 'half.wav');
	fs.writeFileSync(file, wav);
	return file;
}

test('the phone\'s sensors in the page', { skip, timeout: 240_000 }, async t => {
	const world = new World();
	world.commit('anna/s', SHADERS);
	const run = await new Bench([['anna', 'https://git.test/anna/s']]).run();
	assert.deepEqual(run.refused, []);
	const site = withPages(run.out);

	async function visit(shader: string, options: TabOptions, during: (tab: Tab, asked: string[]) => Promise<void>): Promise<void> {
		t.signal.throwIfAborted();
		const server = await serve(site);
		try {
			const tab = await Tab.open(server.url, `shaders/anna/${shader}/`, { before: KEEP, ...options, ...options.before && { before: KEEP + options.before } });
			// What waits for a value that never comes ends with its Chrome.
			const close = (): void => tab.close();
			t.signal.addEventListener('abort', close);
			try {
				await tab.shown();
				await during(tab, server.asked);
				assert.deepEqual(await tab.evaluate('broken'), []);
			} finally {
				t.signal.removeEventListener('abort', close);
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
		assert.deepEqual(asked.filter(rel => rel.startsWith('sources/')), []);
		assert.equal(await tab.evaluate(`Object.values(listening).every(count => count === 0)`), true);
		assert.equal(await tab.evaluate('asked.length'), 0);
	}));

	await t.test('what only a vertex shader reads asks for the motion, and is named in the sentence about the phone', () => {
		const page = fs.readFileSync(path.join(site, 'shaders/anna/Vertex/index.html'), 'utf8');
		assert.match(page, /data-motion/);
		assert.match(page, /feels the magnetic field of the earth/);
	});

	await t.test('a sound: the page says that it plays none, and the rate is asked once, not in every frame', () => visit('Tone', {}, async tab => {
		await press(tab);
		assert.equal(await tab.evaluate(SAID), 'This shader has a sound of its own, which the page does not play. The app does.');
		for (let frame = 0; frame < 30; frame++) await tab.frame(16);
		assert.equal(await tab.evaluate('audios.length'), 1);
		await stop(tab);
		await until(tab, () => tab.evaluate<boolean>(`audios.every(audio => audio.state === 'closed')`));
	}));

	await t.test('motion: gravity and linear arrive, and the listener is gone after the end', () => visit('Motion', {}, async (tab, asked) => {
		await sense(tab, 'accelerometer', xyz(1, 2, 12));
		await sense(tab, 'linear-acceleration', xyz(1, 2, 3));
		await press(tab);
		await until(tab, async () => (await latest(tab, 'linear'))?.[2] === 3);
		const [x = NaN, y = NaN, z = NaN] = (await latest(tab, 'gravity')) ?? [];
		assert.ok(Math.abs(x) < 1e-5 && Math.abs(y) < 1e-5 && Math.abs(z - 9) < 1e-5, `${x}, ${y}, ${z}: the felt acceleration less the linear one`);
		assert.ok(asked.includes('sources/motion.js') && !asked.includes('sources/camera.js'));
		assert.equal(await tab.evaluate('listening.devicemotion'), 1);
		await stop(tab);
		assert.equal(await tab.evaluate('listening.devicemotion'), 0);
	}));

	await t.test('the accelerometer and the gyroscope as readings of their own, in Android\'s units and axes, however the screen is turned', () => visit('Plain', {}, async tab => {
		await sense(tab, 'accelerometer', xyz(1, 2, 9));
		await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
		// Chrome is told rad/s, says deg/s to the page, and the page rad/s to the engine.
		await sense(tab, 'gyroscope', xyz(0.1, -0.2, 0.3));
		await tab.evaluate(`import('/community/sources/motion.js').then(({ open }) => {
			window.readings = {};
			open({ sensed: (type, values) => { readings[type] = Array.from(values); }, felt: () => {} }, new Set([1, 4]));
		})`);
		const near = async (type: number, wanted: number[]) => tab.evaluate<boolean>(`(readings[${type}] ?? []).every((value, i) => Math.abs(value - ${JSON.stringify(wanted)}[i]) < 1e-3) && !!readings[${type}]`);
		await until(tab, () => tab.evaluate<boolean>(`readings[4]?.[2] > 0.29 && readings[1]?.[2] === 9`));
		assert.ok(await near(1, [1, 2, 9]), 'accelerometer');
		assert.ok(await near(4, [0.1, -0.2, 0.3]), 'gyroscope');
		// Android's axes are of the phone as it is built, whichever way the screen is turned.
		await tab.call('Emulation.setDeviceMetricsOverride', { width: 800, height: 400, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
		await tab.evaluate('delete readings[1]; delete readings[4]');
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'accelerometer', reading: xyz(3, 2, 9) });
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'gyroscope', reading: xyz(0.4, 0.5, -0.6) });
		await until(tab, () => tab.evaluate<boolean>(`readings[1]?.[0] === 3 && readings[4]?.[0] > 0.39`));
		assert.ok(await near(4, [0.4, 0.5, -0.6]), 'gyroscope in landscape');
	}));

	await t.test('lists: the readings of a sensor, what a finger does', () => visit('Lists', {}, async tab => {
		await sense(tab, 'accelerometer', xyz(1, 2, 9));
		await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
		await sense(tab, 'gyroscope', xyz(0.1, -0.2, 0.3));
		// What an iPhone is asked for, and what a finger is listened for, is told by the lists too.
		assert.deepEqual(await tab.evaluate(`Object.keys(document.querySelector('.stage').dataset).filter(key => key === 'motion' || key === 'touch').sort()`), ['motion', 'touch']);
		await press(tab);
		// Each frame's rows as they were given, the frames in which something came.
		const rows = (list: string) => tab.evaluate<number[][]>(`(() => {
			const found = [];
			let last;
			for (const [name, values] of given) {
				if (name === '${list}Count' && values[0] > 0 && last) for (let i = 0; i < values[0]; i++) found.push(last.slice(4 * i, 4 * i + 4));
				if (name?.startsWith('${list}[') || name === '${list}') last = values;
			}
			return found;
		})()`);
		await until(tab, async () => (await rows('rawGyroscope')).some(([, , z]) => Math.abs(z! - 0.3) < 1e-3));
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'accelerometer', reading: xyz(3, 2, 9) });
		await until(tab, async () => (await rows('rawAccelerometer')).some(([x]) => x === 3));
		const box = await tab.evaluate<{ x: number; y: number; width: number; height: number; pixels: number[] }>(`(() => {
			const canvas = document.querySelector('.stage canvas');
			const { x, y, width, height } = canvas.getBoundingClientRect();
			return { x, y, width, height, pixels: [canvas.width, canvas.height] };
		})()`);
		const [wide = 0, high = 0] = box.pixels;
		const at = (share: number) => [{ x: box.x + box.width * share, y: box.y + box.height / 4 }];
		await tab.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.25) });
		await tab.call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.5) });
		await tab.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await until(tab, async () => (await rows('rawTouches')).length >= 3);
		const did = await rows('rawTouches');
		// x and y from the bottom left in the picture's pixels, 4 * finger + what.
		assert.deepEqual(did.map(([, , what]) => what), [1, 2, 3], JSON.stringify(did));
		for (const [i, share] of [0.25, 0.5, 0.5].entries()) {
			assert.ok(Math.abs(did[i]![0]! - wide * share) < 2 && Math.abs(did[i]![1]! - high * 0.75) < 2, JSON.stringify([did, wide, high]));
		}
		assert.ok(did.every(([, , , seconds]) => seconds! >= 0 && seconds! < 60), JSON.stringify(did));
		// Two fingers that move in one frame, which a browser tells one after the other: in the order of time.
		const two = (a: number, b: number) => [{ ...at(a)[0], id: 0 }, { ...at(b)[0], id: 1 }];
		await tab.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(0.2, 0.6) });
		for (const step of [0.01, 0.02, 0.03]) await tab.call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(0.2 + step, 0.6 + step) });
		await tab.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await until(tab, async () => (await rows('rawTouches')).filter(([, , what]) => what! % 4 === 3).length >= 3);
		const both = (await rows('rawTouches')).slice(3);
		assert.deepEqual([...new Set(both.map(([, , what]) => Math.floor(what! / 4)))].sort(), [0, 1], JSON.stringify(both));
		assert.ok(both.every(([, , , seconds]) => seconds! >= 0), JSON.stringify(both));
		// The time in a hidden page is in no row.
		await hide(tab, true);
		await new Promise(resolve => setTimeout(resolve, 1500));
		const before = (await rows('rawAccelerometer')).length;
		await hide(tab, false);
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'accelerometer', reading: xyz(5, 2, 9) });
		await until(tab, async () => (await rows('rawAccelerometer')).some(([x]) => x === 5));
		const after = (await rows('rawAccelerometer')).slice(before);
		assert.ok(after.every(([, , , seconds]) => seconds! >= 0 && seconds! < 1), JSON.stringify(after));
	}));

	await t.test('motion with a plain orientation event: gravity is of how the phone lies, whatever the accelerometer says', () => visit('Motion', {}, async tab => {
		await sense(tab, 'accelerometer', xyz(0, 0, 12));
		await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
		await sense(tab, 'relative-orientation', { quaternion: { x: 0, y: 0, z: 0, w: 1 } });
		await press(tab);
		await until(tab, async () => Math.abs(((await latest(tab, 'gravity'))?.[2] ?? 0) - 9.80665) < 1e-3);
		await stop(tab);
		assert.equal(await tab.evaluate('listening.deviceorientation'), 0);
	}));

	await t.test('motion that the browser does not give: the shader runs at once with the stand-in', () => visit('Motion', {}, async tab => {
		await press(tab);
		for (let frame = 0; frame < 20; frame++) await tab.frame(16);
		assert.deepEqual((await latest(tab, 'linear'))?.join(), '0,0,0');
		assert.equal((await latest(tab, 'gravity'))?.[1], Math.fround(6.9));
		await until(tab, async () => /No motion sensor answers/.test(await tab.evaluate<string>(SAID)));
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
			await until(tab, async () => (await latest(tab, 'gravity'))?.[2] !== Math.fround(6.9));
			const [, , z = 0] = (await latest(tab, 'gravity')) ?? [];
			assert.ok(Math.abs(z + 9.81) < 0.05, `${z}: the opposite sign, as WebKit has it`);
		});
		await visit('Motion', { before: ASKS }, async tab => {
			await sense(tab, 'accelerometer', xyz(0, 0, 9.81));
			await tab.tap('.run');
			await tab.evaluate(`answer('denied')`);
			assert.equal(await tab.running(), true);
			for (let frame = 0; frame < 20; frame++) await tab.frame(16);
			assert.equal((await latest(tab, 'gravity'))?.[1], Math.fround(6.9));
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
			// The phone at rest is not turned about z.
			await until(tab, async () => Math.abs((await latest(tab, 'rotationVector'))?.[2] ?? 0) > 0.1);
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

	await t.test('a phone without a compass: the matrix is of how it lies, and north is where it began', () => visit('Turn', {}, async tab => {
		await sense(tab, 'relative-orientation', { quaternion: { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } });
		await press(tab);
		await until(tab, async () => Math.abs((await latest(tab, 'rotationVector'))?.[2] ?? 0) > 0.1);
		const [azimuth = NaN, pitch = NaN] = (await latest(tab, 'orientation')) ?? [];
		assert.ok(Math.abs(azimuth - Math.PI / 2) < 1e-3 && Math.abs(pitch) < 1e-3, `${azimuth}, ${pitch}`);
	}));

	await t.test('half a turn of the screen, which keeps its size, turns the matrix, and the shader goes on', () => visit('Turn', { angle: 90 }, async tab => {
		await sense(tab, 'absolute-orientation', { quaternion: { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } });
		await press(tab);
		await until(tab, async () => Math.abs((await latest(tab, 'rotationVector'))?.[2] ?? 0) > 0.1);
		const azimuth = async () => Math.abs((await latest(tab, 'orientation'))?.[0] ?? NaN);
		assert.ok(Math.abs(await azimuth() - Math.PI) < 1e-3, `${await azimuth()}`);
		const size = `[document.querySelector('canvas').width, document.querySelector('canvas').height]`;
		const before = await tab.evaluate(size);
		const [time = NaN] = (await latest(tab, 'time')) ?? [];
		await tab.evaluate(`void (window.turned = new Promise(resolve => screen.orientation.addEventListener('change', () => resolve(true), { once: true })))`);
		await tab.call('Emulation.setDeviceMetricsOverride', { width: 412, height: 800, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapeSecondary', angle: 270 } });
		await tab.evaluate('turned');
		await tab.frame(16);
		assert.ok(await azimuth() < 1e-3, `${await azimuth()}`);
		assert.deepEqual(await tab.evaluate(size), before);
		assert.ok(((await latest(tab, 'time'))?.[0] ?? 0) > time);
	}));

	await t.test('the gyroscope turns (1, 1, 1) like the phone from where Run was pressed, and the time in a hidden page is no turn', () => visit('Spin', {}, async tab => {
		const lies = (degrees: number) => ({ quaternion: { x: 0, y: 0, z: Math.sin(degrees * Math.PI / 360), w: Math.cos(degrees * Math.PI / 360) } });
		const spins = async (expected: number[]) => {
			const spin = (await latest(tab, 'gyroscope')) ?? [];
			assert.ok(expected.every((value, i) => Math.abs(value - (spin[i] ?? NaN)) < 1e-2), `${spin.join()} for ${expected.join()}`);
		};
		const vectorIs = (z: number) => until(tab, async () => Math.abs(Math.abs((await latest(tab, 'rotationVector'))?.[2] ?? 0) - z) < 1e-2);
		await sense(tab, 'relative-orientation', lies(60));
		// It says all the time that the phone spins, which adds up to a turn where it is added up.
		await sense(tab, 'gyroscope', xyz(0, 0, 1));
		await sense(tab, 'accelerometer', xyz(0, 0, 9.81));
		await sense(tab, 'linear-acceleration', xyz(0, 0, 0));
		await press(tab);
		await vectorIs(0.5);
		await spins([1, 1, 1]);
		await hide(tab, true);
		assert.equal(await tab.frame(60_000), 0);
		await hide(tab, false);
		for (let frame = 0; frame < 5; frame++) await tab.frame(16);
		await spins([1, 1, 1]);
		await tab.call('Emulation.setSensorOverrideReadings', { type: 'relative-orientation', reading: lies(150) });
		await vectorIs(Math.sin(75 * Math.PI / 180));
		await spins([-1, 1, 1]);
	}));

	await t.test('a camera that is open is not opened again when the page says once more that it is shown', () => visit('Camera', { flags: FAKE }, async tab => {
		await press(tab);
		await until(tab, () => isOpen(tab));
		await hide(tab, false);
		await tab.frame(16);
		assert.equal(await tab.evaluate('sent'), 1);
		await stop(tab);
		assert.equal(await isOpen(tab), false);
	}));

	await t.test('the camera: its picture, cropped and not stretched; closed at the end, and while the page is hidden', () => visit('Camera', { flags: FAKE, width: 412, height: 500 }, async tab => {
		await press(tab);
		await until(tab, async () => await tab.evaluate<boolean>('streams.length > 0'));
		const { width = 0, height = 0 } = await tab.evaluate<{ width: number; height: number }>('streams[0].getVideoTracks()[0].getSettings()');
		const [surfaceWidth, surfaceHeight] = await tab.evaluate<[number, number]>(`[document.querySelector('canvas').width, document.querySelector('canvas').height]`);
		assert.notEqual(width / height, 480 / 640, 'the live picture has another shape than the drawn one');
		// How much wider than high a picture of this size is drawn: 1 is right. The app has the top row of the camera first.
		const stretch = async (across: number, up: number): Promise<number> => {
			const [x = NaN, , , y = NaN] = (await latest(tab, 'cameraOrientation')) ?? [];
			return (x * across / surfaceWidth) / (-y * up / surfaceHeight);
		};
		// Until the picture is there, the uniform is right for the drawn one.
		await until(tab, async () => Math.abs(await stretch(480, 640) - 1) > 1e-3);
		const live = await stretch(width, height);
		assert.ok(Math.abs(live - 1) < 1e-6, `${live}`);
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
			assert.ok(x > 0 && y < 0, `${x}, ${y}`);
			assert.equal(await tab.evaluate('streams.length'), 0);
		});
		await visit('Camera', { before: `navigator.mediaDevices.getUserMedia = () => new Promise(() => {});` }, async tab => {
			await press(tab);
			for (let frame = 0; frame < 10; frame++) await tab.frame(16);
			await stop(tab);
		});
	});

	await t.test('the microphone: the size of the sound, and nothing open after the end or while the page is hidden', async () => {
		const file = squareWave();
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

	await t.test('the microphone\'s samples reach the picture', async () => {
		// Not the analyser's default: the page says how many the app takes.
		const before = `{ const create = BaseAudioContext.prototype.createAnalyser; BaseAudioContext.prototype.createAnalyser = function () { window.analyser = create.call(this); analyser.fftSize = 256; return analyser; }; }`;
		const app = fs.readFileSync(path.join(DIST, 'app', APP_COMMIT, 'app/src/main/java/de/markusfisch/android/shadereditor/hardware/MicInputListener.java'), 'utf8');
		const count = Number(/int SAMPLES = (\d+);/.exec(app)?.[1]);
		await visit('Samples', { before, flags: [...FAKE, `--use-file-for-fake-audio-capture=${squareWave()}`, '--disable-features=AudioServiceSandbox', '--autoplay-policy=no-user-gesture-required'] }, async tab => {
			await press(tab);
			// The page sets it in the task that makes the analyser.
			await until(tab, () => tab.evaluate<boolean>('window.analyser !== undefined'));
			assert.equal(await tab.evaluate('analyser.fftSize'), count);
			assert.ok(((await latest(tab, 'soundRate'))?.[0] ?? 0) >= 8000);
			// Right after its frame a canvas still has what was drawn.
			const red = () => tab.evaluate<number>(`(async () => {
				await test.frame(16);
				const copy = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
				copy.drawImage(document.querySelector('.stage canvas'), 0, 0, 1, 1);
				return copy.getImageData(0, 0, 1, 1).data[0];
			})()`);
			await until(tab, async () => await red() > 100);
			await stop(tab);
			assert.equal(await isOpen(tab), false);
		});
	});

	await t.test('the microphone is asked for only by Run, and a refusal is said', async () => {
		await visit('Samples', { before: REFUSES }, async tab => {
			assert.equal(await tab.evaluate('asked.length'), 0, 'not before Run');
			await press(tab);
			const said = () => tab.evaluate<string>(SAID);
			await until(tab, async () => await said() !== '');
			assert.match(await said(), /microphone was not allowed/);
			assert.equal(await tab.running(), true, 'it runs on, in silence');
		});
	});

	await t.test('what the phone plays is heard through the microphone, asked for once, by Run, and the page says so', async () => {
		const flags = [...FAKE, `--use-file-for-fake-audio-capture=${squareWave()}`, '--disable-features=AudioServiceSandbox', '--autoplay-policy=no-user-gesture-required'];
		await visit('Played', { flags }, async tab => {
			assert.equal(await tab.evaluate('sent'), 0, 'not before Run');
			await press(tab);
			assert.equal(await tab.evaluate(SAID), 'In the app this hears what the phone plays. Here it hears your microphone.');
			const loud = () => tab.evaluate<boolean>(`(async () => {
				await test.frame(16);
				const copy = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
				copy.drawImage(document.querySelector('.stage canvas'), 0, 0, 1, 1);
				const [red, green] = copy.getImageData(0, 0, 1, 1).data;
				return red > 100 && green > 100;
			})()`);
			await until(tab, loud);
			assert.equal(await tab.evaluate('sent'), 1);
			await stop(tab);
			assert.equal(await isOpen(tab), false);
			assert.equal(await tab.evaluate(SAID), '');
		});
		await visit('Played', { before: REFUSES }, async tab => {
			await press(tab);
			await until(tab, async () => /microphone was not allowed/.test(await tab.evaluate<string>(SAID)));
			assert.equal(await tab.evaluate('asked.length'), 1);
			assert.equal(await tab.running(), true, 'it runs on, in silence');
		});
		await visit('Plain', {}, async tab => {
			await press(tab);
			assert.equal(await tab.evaluate('sent'), 0);
			assert.equal(await tab.evaluate(SAID), '');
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
		// Not this computer's battery, and not what the page says until it hears of one (70 %, not charging).
		const before = `Navigator.prototype.getBattery = async () => Object.assign(new EventTarget(), { level: 0.43, charging: true });`;
		for (const dark of [false, true]) await visit('System', { dark, before }, async tab => {
			await press(tab);
			await until(tab, async () => (await latest(tab, 'powerConnected'))?.[0] === 1);
			const [level = 0] = (await latest(tab, 'battery')) ?? [];
			assert.ok(Math.abs(level - 0.43) < 1e-3, `${level}`);
			await until(tab, async () => (await latest(tab, 'nightMode'))?.[0] === (dark ? 1 : 0));
			assert.equal((await latest(tab, 'locked'))?.[0], 0);
			assert.deepEqual((await latest(tab, 'covered'))?.join(), '0,0,0,0');
			assert.equal((await latest(tab, 'utcOffset'))?.[0], await tab.evaluate('-new Date().getTimezoneOffset() * 60'));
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
