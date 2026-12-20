// What stands in for the phone's cameras: a drawn face, and how it fills the surface.
import type { Size } from '../../format/run.ts';

/** Upright, as the picture of a phone's camera is. */
const WIDTH = 480;
const HEIGHT = 640;

/** The picture fills the surface and is cropped at two sides, as in the app; it is never stretched. */
export function cameraFit([width, height]: Size, camera?: HTMLVideoElement): { orientation: number[]; addent: number[] } {
	const wider = width / height / (camera ? camera.videoWidth / camera.videoHeight : WIDTH / HEIGHT);
	const x = Math.min(1, wider);
	const y = Math.min(1, 1 / wider);
	return { orientation: [x, 0, 0, y], addent: [(1 - x) / 2, (1 - y) / 2] };
}

export function drawCameraPicture(): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = WIDTH;
	canvas.height = HEIGHT;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('no 2D canvas');
	drawRoom(context);
	drawFace(context, WIDTH / 2, HEIGHT * 0.45);
	drawColourBars(context);
	return canvas;
}

function drawRoom(context: CanvasRenderingContext2D): void {
	const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
	background.addColorStop(0, '#2b4a6b');
	background.addColorStop(1, '#8a6a4a');
	context.fillStyle = background;
	context.fillRect(0, 0, WIDTH, HEIGHT);

	context.strokeStyle = 'rgba(255,255,255,.35)';
	context.lineWidth = 1;
	const line = (fromX: number, fromY: number, toX: number, toY: number) => {
		context.beginPath();
		context.moveTo(fromX, fromY);
		context.lineTo(toX, toY);
		context.stroke();
	};
	for (let x = 0; x <= WIDTH; x += 40) line(x, 0, x, HEIGHT);
	for (let y = 0; y <= HEIGHT; y += 40) line(0, y, WIDTH, y);
}

function drawFace(context: CanvasRenderingContext2D, x: number, y: number): void {
	// Any angle of a full turn or more closes an ellipse.
	const FULL = 7;
	const fillEllipse = (colour: string, centreX: number, centreY: number, radiusX: number, radiusY: number, from = 0, to = FULL) => {
		context.fillStyle = colour;
		context.beginPath();
		context.ellipse(centreX, centreY, radiusX, radiusY, 0, from, to);
		context.fill();
	};
	fillEllipse('#e8b58f', x, y, 105, 135);
	fillEllipse('#3a2a22', x, y - 95, 110, 60, Math.PI, 0);   // hair
	for (const eye of [x - 45, x + 45]) fillEllipse('#fff', eye, y - 15, 22, 14);
	for (const eye of [x - 45, x + 45]) {
		context.fillStyle = '#222';
		context.beginPath();
		context.arc(eye, y - 15, 8, 0, FULL);
		context.fill();
	}

	context.strokeStyle = '#a04030';
	context.lineWidth = 6;
	context.beginPath();
	context.arc(x, y + 45, 45, 0.15 * Math.PI, 0.85 * Math.PI);
	context.stroke();
}

function drawColourBars(context: CanvasRenderingContext2D): void {
	const colours = ['#e33', '#fb2', '#3c4', '#2bd', '#44e', '#b4d'];
	const width = WIDTH / colours.length;
	for (const [i, colour] of colours.entries()) {
		context.fillStyle = colour;
		context.fillRect(i * width, HEIGHT - 40, width, 40);
	}
}
