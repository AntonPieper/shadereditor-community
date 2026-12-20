// A source that holds a camera or a microphone: open while the page is shown, let go of while it is hidden.
import type { Source } from '../senses.ts';

/** `attach` makes use of the stream and gives back what ends that use. Throws where the browser or the person says no. */
export async function hold(constraints: MediaStreamConstraints, attach: (stream: MediaStream) => Promise<() => void>): Promise<Source> {
	let turn = 0;
	let stream: MediaStream | null = null;
	let detach: (() => void) | null = null;
	/** It is open, or on its way. */
	let isOn = false;
	const stop = (): void => {
		turn++;
		isOn = false;
		stream?.getTracks().forEach(track => track.stop());
		detach?.();
		stream = detach = null;
	};
	const start = async (): Promise<void> => {
		if (isOn || document.hidden) return;
		isOn = true;
		const mine = ++turn;
		const got = await navigator.mediaDevices.getUserMedia(constraints).catch(thrown => {
			if (mine === turn) isOn = false;
			throw thrown;
		});
		if (mine !== turn) return got.getTracks().forEach(track => track.stop());
		stream = got;
		// The person may have answered late, and looks at something else by now.
		if (document.hidden) return stop();
		got.getTracks().forEach(track => { track.onended = stop; });
		let end: () => void;
		try {
			end = await attach(got);
		} catch (thrown) {
			if (mine === turn) stop();
			throw thrown;
		}
		if (mine === turn) detach = end;
		else end();
	};
	await start();
	return { close: stop, rest: stop, resume: () => void start().catch(() => { /* the stand-in */ }) };
}
