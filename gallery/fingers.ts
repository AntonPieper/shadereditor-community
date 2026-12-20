// The fingers on a canvas, as a shader has them: 0..1 of the surface, from the bottom up.
import type { Finger, Point } from './engine/engine.ts';

interface Held extends Finger {
	/** It has left the canvas. */
	isUp: boolean;
}

export class Fingers {
	private readonly canvas: HTMLCanvasElement;
	private readonly held = new Map<number, Held>();
	private lastMoved: Finger | null = null;

	/** Listens for as long as the canvas is there. */
	constructor(canvas: HTMLCanvasElement) {
		this.canvas = canvas;
		canvas.addEventListener('pointerdown', event => this.press(event));
		canvas.addEventListener('pointermove', event => this.move(event));
		canvas.addEventListener('pointerup', event => this.lift(event));
		canvas.addEventListener('pointercancel', event => this.lift(event));
		canvas.addEventListener('contextmenu', event => event.preventDefault());
	}

	/** Those that are down, in the order they came. */
	get down(): Finger[] {
		return [...this.held.values()];
	}

	/** The first one, or the last there was. */
	get last(): Finger | null {
		return this.lastMoved;
	}

	/** A frame has shown them: only now are those gone that were lifted, so that a short tap is seen once at least. */
	forgetLifted(): void {
		for (const [id, { isUp }] of this.held) if (isUp) this.held.delete(id);
	}

	private pointOf({ clientX, clientY }: PointerEvent): Point {
		const { left, top, width, height } = this.canvas.getBoundingClientRect();
		return [(clientX - left) / width, 1 - (clientY - top) / height];
	}

	private press(event: PointerEvent): void {
		if (event.button !== 0) return;
		this.canvas.setPointerCapture(event.pointerId);
		const point = this.pointOf(event);
		this.held.set(event.pointerId, { at: point, start: point, isUp: false });
		this.move(event);
	}

	private move(event: PointerEvent): void {
		const finger = this.held.get(event.pointerId);
		if (!finger || finger.isUp) return;
		finger.at = this.pointOf(event);
		const [first] = this.held.values();
		if (finger === first) this.lastMoved = finger;
	}

	private lift(event: PointerEvent): void {
		const finger = this.held.get(event.pointerId);
		if (finger) finger.isUp = true;
	}
}
