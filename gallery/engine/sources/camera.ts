// cameraBack or cameraFront: the picture of the camera, which nothing but this page's canvas ever sees.
import type { Sense, Source } from '../sensing.ts';
import { hold } from './media.ts';

export function open(sense: Sense, uses: ReadonlySet<string>): Promise<Source> {
	const video = document.createElement('video');
	video.muted = video.playsInline = true;
	return hold({ video: { facingMode: { ideal: uses.has('cameraBack') ? 'environment' : 'user' } } }, async stream => {
		video.srcObject = stream;
		await video.play().catch(thrown => {
			video.srcObject = null;
			throw thrown;
		});
		sense.video = video;
		return () => {
			video.srcObject = null;
			sense.video = null;
		};
	});
}
