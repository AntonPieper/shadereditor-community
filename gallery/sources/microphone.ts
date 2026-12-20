// How loud it is: the mean of the size of the samples, 0 to 1, as the app takes it. The sound goes nowhere.
import type { AppEngine } from '../engine.ts';
import type { Source } from '../senses.ts';
import { hold } from './media.ts';

const amplitudeOf = (samples: Float32Array): number => samples.reduce((sum, sample) => sum + Math.abs(sample), 0) / samples.length;

export async function open(engine: AppEngine): Promise<Source> {
	let read: (() => number) | null = null;
	// What the app has: the microphone as it is, with no echo cancelling, no noise reduction and no gain control.
	const source = await hold({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }, async stream => {
		const context = new AudioContext();
		const analyser = context.createAnalyser();
		const silent = context.createGain();
		silent.gain.value = 0;
		const samples = new Float32Array(analyser.fftSize);
		try {
			// Silent, but pulled: an analyser that leads nowhere is not run by every browser.
			context.createMediaStreamSource(stream).connect(analyser).connect(silent).connect(context.destination);
			await context.resume();
		} catch (thrown) {
			void context.close();
			throw thrown;
		}
		read = () => {
			analyser.getFloatTimeDomainData(samples);
			return amplitudeOf(samples);
		};
		return () => {
			read = null;
			engine.heard(0);
			void context.close();
		};
	});
	return { ...source, update() { if (read) engine.heard(read()); } };
}
