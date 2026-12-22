// The fingers on a canvas, told to the engine as an Android view tells them: in pixels of the surface from the top
// left, with the actions of MotionEvent.
import type { Engine } from './engine.ts';

const DOWN = 0;
const UP = 1;
const MOVE = 2;
const CANCEL = 3;

/** What Android gives a finger's size as; a browser does not say. */
const SIZE = 1;

interface Finger { x: number; y: number }

export class Fingers {
	private readonly canvas: HTMLCanvasElement;
	private readonly engine: Engine;
	/** Those that are down, in the order they came. */
	private readonly held = new Map<number, Finger>();

	/** Listens for as long as the canvas is there. */
	constructor(canvas: HTMLCanvasElement, engine: Engine) {
		this.canvas = canvas;
		this.engine = engine;
		canvas.addEventListener('pointerdown', event => this.press(event));
		canvas.addEventListener('pointermove', event => this.move(event));
		canvas.addEventListener('pointerup', event => this.lift(event, UP));
		canvas.addEventListener('pointercancel', event => this.lift(event, CANCEL));
		canvas.addEventListener('contextmenu', event => event.preventDefault());
		// The touch is the shader's alone. Else Chrome waits for a gesture and holds back what can wait for about
		// 100 ms, and with it the word that the GPU is done with a frame: the picture stands.
		canvas.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
	}

	private tell(action: number): void {
		this.engine.touch(action, [...this.held.values()].flatMap(({ x, y }) => [x, y, SIZE]));
	}

	private place({ pointerId, clientX, clientY }: PointerEvent): void {
		const { left, top, width, height } = this.canvas.getBoundingClientRect();
		this.held.set(pointerId, { x: (clientX - left) / width * this.canvas.width, y: (clientY - top) / height * this.canvas.height });
	}

	private press(event: PointerEvent): void {
		if (event.button !== 0) return;
		this.canvas.setPointerCapture(event.pointerId);
		this.place(event);
		this.tell(this.held.size === 1 ? DOWN : MOVE);
	}

	private move(event: PointerEvent): void {
		if (!this.held.has(event.pointerId)) return;
		this.place(event);
		this.tell(MOVE);
	}

	private lift(event: PointerEvent, action: number): void {
		if (!this.held.has(event.pointerId)) return;
		this.place(event);
		if (this.held.size === 1) this.tell(action);
		this.held.delete(event.pointerId);
		if (this.held.size) this.tell(MOVE);
	}
}
