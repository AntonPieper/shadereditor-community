// The picture of a camera, which nothing but this page's canvas ever sees.
import type { Source } from '../senses.ts';
import { hold } from './media.ts';

/** `show` gets the picture once it is there, and null when it is gone. */
export function open(isFront: boolean, show: (video: HTMLVideoElement | null) => void): Promise<Source> {
	const video = document.createElement('video');
	video.muted = video.playsInline = true;
	return hold({ video: { facingMode: { ideal: isFront ? 'user' : 'environment' } } }, async stream => {
		video.srcObject = stream;
		await video.play().catch(thrown => {
			video.srcObject = null;
			throw thrown;
		});
		show(video);
		return () => {
			video.srcObject = null;
			show(null);
		};
	});
}
