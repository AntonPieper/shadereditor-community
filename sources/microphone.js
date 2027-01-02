import { hold } from './media.js';
export async function open(engine) {
    let read = null;
    // What the app has: the microphone as it is, with no echo cancelling, no noise reduction and no gain control.
    const source = await hold({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }, async (stream) => {
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        const silent = context.createGain();
        silent.gain.value = 0;
        analyser.fftSize = engine.microphoneSamples();
        const samples = new Float32Array(analyser.fftSize);
        try {
            // Silent, but pulled: an analyser that leads nowhere is not run by every browser.
            context.createMediaStreamSource(stream).connect(analyser).connect(silent).connect(context.destination);
            await context.resume();
        }
        catch (thrown) {
            void context.close();
            throw thrown;
        }
        read = () => {
            analyser.getFloatTimeDomainData(samples);
            return samples;
        };
        return () => {
            read = null;
            engine.heard(samples.fill(0));
            void context.close();
        };
    });
    return { ...source, update() { if (read)
            engine.heard(read()); } };
}
