// A shader's own sound in the page: the app's samples, a button, and silence where it belongs. The browser's loudspeaker
// is Chrome's, muted; what it is given is looked at. Needs a Chrome (set CHROME).
import assert from 'node:assert/strict';
import test from 'node:test';
import { serve, Tab, type Hold, type TabOptions } from './browser.ts';
import { Bench, MIT, readme, skip, withPages, World } from './helpers.ts';

const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
const TONE = 'uniform int soundPosition; uniform int soundRate;\nout vec4 c;\nfloat tone() { return 0.25 * sin(6.2831853 * float((soundPosition + int(gl_FragCoord.x)) * 440 % soundRate) / float(soundRate)); }\n';
const picture = (sound: string, more = '', blue = '0.5'): string => `${HEAD}#pragma se sound "${sound}"\n${more}uniform vec2 resolution;\nout vec4 c;\nvoid main() { c = vec4(gl_FragCoord.xy / resolution, ${blue}, 1.0); }\n`;

const SHADERS: Record<string, string> = {
	LICENSE: MIT,
	'README.md': readme([['Mine', ['Tone', 'Reads', 'Broken', 'Shown'].map(name => [name, `${name}.frag`] as [string, string])]]),
	'Tone.frag': picture('tone.glsl.frag'),
	'tone.glsl.frag': `${HEAD}${TONE}void main() { c = vec4(tone(), -tone(), 0.0, 1.0); }\n`,
	// How loud it is stands in a pass of the picture.
	'Reads.frag': picture('reads.glsl.frag'),
	'reads.glsl.frag': `${HEAD}#pragma se input "loud.glsl.frag"\nuniform highp sampler2D loud;\n${TONE}void main() { c = vec4(vec2(tone() * texelFetch(loud, ivec2(1, 0), 0).g), 0.0, 1.0); }\n`,
	'loud.glsl.frag': `${HEAD}#pragma se pass size=2x1\n#pragma se output format=rgba16f\nout vec4 c;\nvoid main() { c = vec4(0.0, gl_FragCoord.x > 1.0 ? 0.5 : 0.0, 0.0, 1.0); }\n`,
	'Broken.frag': picture('broken.glsl.frag'),
	'broken.glsl.frag': `${HEAD}out vec4 c;\nvoid main() { c = vec4(nothing); }\n`,
	'Shown.frag': picture('block.glsl.frag', 'uniform highp sampler2D soundSamples;\n', 'step(0.05, texelFetch(soundSamples, ivec2(2047, 0), 0).r)'),
	// High and low in turns of 20 samples, which a frame of 16 ms is no multiple of.
	'block.glsl.frag': `${HEAD}uniform int soundPosition;\nout vec4 c;\nvoid main() { c = vec4(vec2(((soundPosition + int(gl_FragCoord.x)) / 20) % 2 == 0 ? 0.15 : -0.15), 0.0, 1.0); }\n`,
};

/** In the page: `played` is what the loudspeaker was given, `rests` how the sound was told to rest, `audios` who plays. */
const KEEP = `window.played = []; window.audios = [];
{
	const post = MessagePort.prototype.postMessage;
	MessagePort.prototype.postMessage = function (data, ...rest) {
		if (data?.pairs) played.push({ first: data.first, pairs: [...data.pairs] });
		return post.call(this, data, ...rest);
	};
	const Audio = window.AudioContext;
	window.AudioContext = class extends Audio { constructor(...args) { super(...args); audios.push(this); } };
}`;
const BUTTON = `(document.querySelector('.sound').hidden ? 'none' : document.querySelector('.sound').textContent)`;
const SAID = `document.querySelector('.about [role=status]').textContent`;

async function until(tab: Tab, done: string): Promise<void> {
	while (!await tab.evaluate<boolean>(done)) await tab.frame(16);
}

test('a shader\'s own sound in the page', { skip, timeout: 240_000 }, async t => {
	const world = new World();
	world.commit('anna/s', SHADERS);
	const run = await new Bench([['anna', 'https://git.test/anna/s']]).run();
	assert.deepEqual(run.refused, []);
	const site = withPages(run.out);
	const visit = (name: string, during: (tab: Tab) => Promise<void>, { hold, ...options }: TabOptions & { hold?: Hold } = {}) => t.test(name, async () => {
		const server = await serve(site, hold);
		const tab = await Tab.open(server.url, `shaders/anna/${name.split(':')[0]}/`, { before: KEEP, ...options });
		const close = (): void => tab.close();
		t.signal.addEventListener('abort', close);
		try {
			await tab.shown();
			await during(tab);
			assert.deepEqual(await tab.evaluate('broken'), []);
		} finally {
			t.signal.removeEventListener('abort', close);
			tab.close();
			await server.close();
		}
	});
	const press = async (tab: Tab): Promise<void> => {
		await tab.tap('.run');
		assert.equal(await tab.running(), true);
	};
	/** The samples given from `first` on, once there are so many; the left ones and the right ones. */
	const played = async (tab: Tab, count: number): Promise<{ first: number; left: number[]; right: number[] }> => {
		await until(tab, `played.length * 256 >= ${count}`);
		const blocks = await tab.evaluate<{ first: number; pairs: number[] }[]>(`played.slice(0, ${count / 256})`);
		blocks.forEach(({ first }, i) => assert.equal(first, (blocks[0]?.first ?? 0) + i * 256, 'no block is left out'));
		const pairs = blocks.flatMap(block => block.pairs);
		return { first: blocks[0]?.first ?? -1, left: pairs.filter((_, i) => i % 2 === 0), right: pairs.filter((_, i) => i % 2 === 1) };
	};
	/** What the app makes of 440 Hz that are not too loud: SoundGuard takes out what is slower than 15 Hz. */
	const tone = (count: number, rate: number, loud: number): number[] => {
		let before = 0;
		let out = 0;
		return Array.from({ length: count }, (_, n) => {
			const now = loud * Math.sin(2 * Math.PI * (n * 440 % rate) / rate);
			out = now - before + (1 - 2 * Math.PI * 15 / rate) * out;
			before = now;
			return out;
		});
	};
	const near = (is: number[], should: number[]): void => is.forEach((value, n) => assert.ok(Math.abs(value - (should[n] ?? NaN)) < 5e-4, `sample ${n} is ${value}, not ${should[n]}`));

	await visit('Tone: the app\'s samples from the first on, a button for them, and nothing after Stop', async tab => {
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		const rate = await tab.evaluate<number>('audios[0].sampleRate');
		const { first, left, right } = await played(tab, 8192);
		assert.equal(first, 0);
		near(left, tone(8192, rate, 0.25));
		near(right, tone(8192, rate, -0.25));
		assert.equal(await tab.evaluate(SAID), '');
		await tab.tap('.sound');
		assert.equal(await tab.evaluate(BUTTON), 'Sound off');
		// It fades out, and then the phone plays nothing at all.
		await until(tab, `audios[0].state === 'suspended'`);
		await tab.tap('.sound');
		await until(tab, `${BUTTON} === 'Sound on'`);
		await tab.tap('.stop');
		assert.equal(await tab.evaluate(BUTTON), 'none');
		await until(tab, `audios.length === 1 && audios[0].state === 'closed'`);
	});

	await visit('Tone: out of sight it is silent, and stays so until a tap', async tab => {
		const hide = (isHidden: boolean) => tab.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${isHidden} }); void document.dispatchEvent(new Event('visibilitychange'));`);
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		await hide(true);
		assert.equal(await tab.evaluate(BUTTON), 'Sound off');
		await hide(false);
		await tab.frame(16);
		assert.equal(await tab.evaluate(BUTTON), 'Sound off');
		await tab.tap('.sound');
		await until(tab, `${BUTTON} === 'Sound on'`);
	});

	await visit('Tone: where the browser wants a tap of its own it says so by the button, and that tap is enough', async tab => {
		await press(tab);
		await tab.frame(16);
		assert.equal(await tab.evaluate(BUTTON), 'Sound off');
		assert.equal(await tab.evaluate('played.length'), 0);
		await tab.evaluate('void (refuses = false)');
		await tab.tap('.sound');
		await until(tab, `${BUTTON} === 'Sound on'`);
		await played(tab, 1024);
	}, { before: `${KEEP}
		window.refuses = true;
		{
			const { resume, suspend } = AudioContext.prototype;
			const Audio = window.AudioContext;
			window.AudioContext = class extends Audio { constructor(...args) { super(...args); void suspend.call(this); } };
			AudioContext.prototype.resume = function () { return refuses ? new Promise(() => {}) : resume.call(this); };
		}` });

	await visit('Reads: with 96,000 samples a second it is made as long before it is due as with 48,000', async tab => {
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		assert.equal(await tab.evaluate('audios[0].sampleRate'), 96_000);
		const ahead = await tab.evaluate<number>('begun * 256 / 96000');
		assert.ok(ahead >= 0.048, `${ahead} s`);
	}, { before: `${KEEP} {
		const Audio = window.AudioContext;
		window.AudioContext = class extends Audio { constructor(options) { super({ ...options, sampleRate: 96000 }); } };
		// The blocks drawn in the task that lets it be heard.
		let draws = 0;
		const { drawArrays } = WebGL2RenderingContext.prototype, { postMessage } = MessagePort.prototype;
		WebGL2RenderingContext.prototype.drawArrays = function (...args) { if (!this.canvas.isConnected) draws++; drawArrays.apply(this, args); };
		MessagePort.prototype.postMessage = function (data, ...rest) {
			if (data?.isOn) { const before = draws; queueMicrotask(() => { window.begun ??= draws - before; }); }
			return postMessage.call(this, data, ...rest);
		};
	}` });

	await visit('Reads: what a pass of the picture holds is in the sound', async tab => {
		await press(tab);
		// Black before the picture's first frame.
		await until(tab, `Math.max(...(played.at(-1)?.pairs ?? [0])) > 0.12`);
		assert.ok(await tab.evaluate<number>(`Math.max(...played.at(-1).pairs)`) < 0.13);
	});

	await visit('Broken: a sound that does not compile stops no picture, the page says it, and nothing is left open', async tab => {
		await press(tab);
		await until(tab, `audios[0].state === 'closed'`);
		assert.equal(await tab.evaluate(BUTTON), 'none');
		assert.equal(await tab.evaluate(SAID), 'Its sound cannot be made here. The picture runs all the same.');
	});

	for (const file of ['sound.js', 'speaker.js']) await visit(`Tone: without ${file}, which did not load, the picture runs, and nothing is left open`, async tab => {
		await press(tab);
		assert.equal(await tab.evaluate(BUTTON), 'none');
		assert.equal(await tab.evaluate(SAID), 'Its sound cannot be made here. The picture runs all the same.');
		await until(tab, `audios[0].state === 'closed'`);
	}, { hold: rel => rel.split('/').pop() !== file });

	await visit('Tone: without WebGL there is no picture, and nothing that plays is left open', async tab => {
		await tab.tap('.run');
		await until(tab, `audios[0]?.state === 'closed'`);
		assert.equal(await tab.evaluate(BUTTON), 'none');
	}, { before: `${KEEP} HTMLCanvasElement.prototype.getContext = () => null;` });

	await visit('Tone: a browser that knows no sound, or gives none, runs the picture and says so', async tab => {
		await press(tab);
		assert.equal(await tab.evaluate(BUTTON), 'none');
		assert.equal(await tab.evaluate(SAID), 'Its sound cannot be made here. The picture runs all the same.');
	}, { before: 'delete window.AudioContext;' });

	// The second context is the one of a canvas that is in no page.
	for (const [what, second] of [['is refused', 'null'], ['is lost at once', `(made.getExtension('WEBGL_lose_context').loseContext(), made)`]]) await visit(`Tone: a second context that ${what} stops no picture, and the page says it`, async tab => {
		await press(tab);
		for (let frame = 0; frame < 5; frame++) await tab.frame(16);
		assert.equal(await tab.running(), true);
		assert.equal(await tab.evaluate(BUTTON), 'none');
		assert.equal(await tab.evaluate(SAID), 'Its sound cannot be made here. The picture runs all the same.');
	}, { before: `${KEEP} {
		const { getContext } = HTMLCanvasElement.prototype;
		HTMLCanvasElement.prototype.getContext = function (...args) {
			const made = getContext.apply(this, args);
			return args[0] !== 'webgl2' || this.isConnected ? made : ${second};
		};
	}` });

	await visit('Tone: a second context that is lost while it is heard stops no picture, and nothing is left open', async tab => {
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		await tab.evaluate(`void second.getExtension('WEBGL_lose_context').loseContext()`);
		await until(tab, `${BUTTON} === 'none' && audios[0].state === 'closed'`);
		assert.equal(await tab.running(), true);
		assert.equal(await tab.evaluate(SAID), 'Its sound cannot be made here. The picture runs all the same.');
	}, { before: `${KEEP} {
		const { getContext } = HTMLCanvasElement.prototype;
		HTMLCanvasElement.prototype.getContext = function (...args) {
			const made = getContext.apply(this, args);
			if (args[0] === 'webgl2' && !this.isConnected) window.second = made;
			return made;
		};
	}` });

	await visit('Tone: it is asked to play inside the tap, which Safari wants', async tab => {
		await tab.evaluate(`document.querySelector('.run').click()`);
		assert.equal(await tab.evaluate('resumed'), 1);
	}, { before: `${KEEP} window.resumed = 0; { const { resume } = AudioContext.prototype; AudioContext.prototype.resume = function () { resumed++; return resume.call(this); }; }` });

	await visit('Tone: switched on again while the phone is just let rest, it is heard', async tab => {
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		await tab.tap('.sound');
		await until(tab, 'window.letRest');
		await tab.tap('.sound');
		await tab.evaluate('letRest()');
		await until(tab, `${BUTTON} === 'Sound on' && audios[0].state === 'running'`);
		for (let frame = 0; frame < 5; frame++) await tab.frame(16);
		assert.equal(await tab.evaluate(BUTTON), 'Sound on');
	}, { before: `${KEEP} {
		// As Safari and Firefox do it: later, and it is running until then.
		const { suspend } = AudioContext.prototype;
		AudioContext.prototype.suspend = function () { return new Promise(rests => { window.letRest = () => rests(suspend.call(this)); }); };
	}` });

	await visit('Shown: a picture that reads the sound has it while nobody hears it', async tab => {
		await press(tab);
		await until(tab, `${BUTTON} === 'Sound on'`);
		await tab.tap('.sound');
		await until(tab, `audios[0].state === 'suspended'`);
		const blue = `(() => { const at = document.createElement('canvas').getContext('2d'); at.drawImage(document.querySelector('.stage canvas'), 0, 0, 1, 1); return at.getImageData(0, 0, 1, 1).data[2]; })()`;
		const seen = new Set<number>();
		while (seen.size < 2) seen.add(await tab.evaluate<number>(`test.frame(16).then(() => ${blue})`));
		assert.deepEqual([...seen].sort((a, b) => a - b), [0, 255]);
	});
});
