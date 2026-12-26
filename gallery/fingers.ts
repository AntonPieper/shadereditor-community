// The fingers on a canvas, told to the engine as an Android view tells them: in pixels of the surface from the top
// left, with the actions of MotionEvent, and what each did, every place the browser has held back too.
import type { Engine } from './engine.ts';
import { COMES, GOES, GONE, place, THERE, type Values } from './places.ts';

const DOWN = 0;
const UP = 1;
const MOVE = 2;
const CANCEL = 3;

/** What Android gives a finger's size as; a browser does not say. */
const SIZE = 1;
/** As many as the app counts. */
const MOST = 10;

interface Finger { number: number; values: Values }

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

	private tell(action: number, places: number[]): void {
		this.engine.touch(action, [...this.held.values()].flatMap(({ values }) => [values.x, values.y, SIZE]), places);
	}

	/** What an event says of a finger. A browser has no size relative to the screen, no tool and no distance. */
	private values(event: PointerEvent): Values {
		const { left, top, width, height } = this.canvas.getBoundingClientRect();
		const scale = this.canvas.width / width;
		const mouse = event.pointerType === 'mouse';
		const pen = event.pointerType === 'pen';
		// The browser's azimuth is where the pen's end points, from the right, clockwise; Android says where its tip
		// points, from the top.
		const turn = (event.azimuthAngle ?? 0) - Math.PI / 2;
		return {
			x: (event.clientX - left) * scale,
			y: (event.clientY - top) / height * this.canvas.height,
			pressure: mouse ? 1 : event.pressure,
			touchMajor: mouse ? 0 : Math.max(event.width, event.height) * scale,
			touchMinor: mouse ? 0 : Math.min(event.width, event.height) * scale,
			orientation: pen ? (turn > Math.PI ? turn - 2 * Math.PI : turn) : 0,
			tilt: pen ? Math.PI / 2 - (event.altitudeAngle ?? Math.PI / 2) : 0,
		};
	}

	private press(event: PointerEvent): void {
		if (event.button !== 0) return;
		const taken = new Set([...this.held.values()].map(finger => finger.number));
		const number = [...Array(MOST).keys()].find(free => !taken.has(free));
		if (number === undefined) return;
		this.canvas.setPointerCapture(event.pointerId);
		const values = this.values(event);
		this.held.set(event.pointerId, { number, values });
		this.tell(this.held.size === 1 ? DOWN : MOVE, place(number, COMES, event.timeStamp, values));
	}

	private move(event: PointerEvent): void {
		const finger = this.held.get(event.pointerId);
		if (!finger) return;
		const held = event.getCoalescedEvents?.() ?? [];
		const places = (held.length ? held : [event]).flatMap(each => {
			finger.values = this.values(each);
			return place(finger.number, THERE, each.timeStamp, finger.values);
		});
		this.tell(MOVE, places);
	}

	private lift(event: PointerEvent, action: number): void {
		const finger = this.held.get(event.pointerId);
		if (!finger) return;
		// A finger that leaves presses no more, and a cancelled one may have no place: it keeps what it said last.
		if (action === UP) {
			const { x, y } = this.values(event);
			finger.values = { ...finger.values, x, y };
		}
		const places = place(finger.number, action === UP ? GOES : GONE, event.timeStamp, finger.values);
		if (this.held.size === 1) {
			this.tell(action, places);
			this.held.delete(event.pointerId);
		} else {
			this.held.delete(event.pointerId);
			this.tell(MOVE, places);
		}
	}
}
