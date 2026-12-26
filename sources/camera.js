import { hold } from './media.js';
/** `show` gets the picture once it is there, and null when it is gone. */
export function open(isFront, show) {
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    return hold({ video: { facingMode: { ideal: isFront ? 'user' : 'environment' } } }, async (stream) => {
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
