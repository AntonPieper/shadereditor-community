// A source that holds a camera or a microphone: open while the page is shown, let go of while it is hidden.
import type { Source } from '../sensing.ts';

/** `attach` makes use of the stream and gives back what ends that use. Throws where the browser or the person says no. */
export async function hold(constraints: MediaStreamConstraints, attach: (stream: MediaStream) => Promise<() => void>): Promise<Source> {
	let turn = 0;
	let stream: MediaStream | null = null;
	let detach: (() => void) | null = null;
	const stop = (): void => {
		turn++;
		stream?.getTracks().forEach(track => track.stop());
		detach?.();
		stream = detach = null;
	};
	const start = async (): Promise<void> => {
		const mine = ++turn;
		const got = await navigator.mediaDevices.getUserMedia(constraints);
		if (mine !== turn) return got.getTracks().forEach(track => track.stop());
		stream = got;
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
