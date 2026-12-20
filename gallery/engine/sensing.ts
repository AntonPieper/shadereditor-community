// What the phone says while a shader runs: the sources it needs are opened when it begins and closed when it ends.
// A source writes what it has into `values` by the name of the uniform; what it has not (yet), the stand-in says (phone.ts).

import { GIVEN_BY } from './names.ts';

export interface Sense {
	values: Record<string, number[]>;
	/** The camera's picture, once there is one. */
	video: HTMLVideoElement | null;
	/** Whether the browser lets the motion of the phone be read: it asks first on iOS, inside a tap. */
	allowed: Promise<boolean>;
}

export interface Source {
	/** Let go of everything. */
	close(): void;
	/** The page is hidden / shown again. */
	rest?(): void;
	resume?(): void;
	/** Before each frame. */
	update?(): void;
}

type Module = { open(sense: Sense, uses: ReadonlySet<string>): Source | Promise<Source> };

/** Which uniforms need which source; a shader that needs none loads none of them. */
const SOURCES: [names: string[], load: () => Promise<Module>][] = [
	[GIVEN_BY.motion, () => import('./sources/motion.ts')],
	[GIVEN_BY.orientation, () => import('./sources/orientation.ts')],
	[GIVEN_BY.camera, () => import('./sources/camera.ts')],
	[GIVEN_BY.microphone, () => import('./sources/microphone.ts')],
	[GIVEN_BY.battery, () => import('./sources/battery.ts')],
	[GIVEN_BY.night, () => import('./sources/night.ts')],
];

export class Sensing {
	private readonly sense: Sense;
	private readonly sources: Source[] = [];
	private isClosed = false;
	private isResting = false;

	constructor(uses: ReadonlySet<string>, allowed: Promise<boolean>) {
		this.sense = { values: {}, video: null, allowed };
		if (uses.has('startRandom')) this.sense.values.startRandom = [Math.random()];
		for (const [names, load] of SOURCES) if (names.some(name => uses.has(name))) void this.add(load, uses);
	}

	/** Refused, or not there: nothing is added, and the stand-in stays. */
	private async add(load: () => Promise<Module>, uses: ReadonlySet<string>): Promise<void> {
		try {
			const source = await (await load()).open(this.sense, uses);
			if (this.isClosed) source.close();
			else {
				this.sources.push(source);
				if (this.isResting) source.rest?.();
			}
		} catch { /* the stand-in stays */ }
	}

	/** What the frame about to be drawn has to read. */
	now(): { phone: Record<string, number[]>; camera?: HTMLVideoElement } {
		for (const source of this.sources) source.update?.();
		return { phone: this.sense.values, ...this.sense.video && { camera: this.sense.video } };
	}

	rest(): void {
		this.isResting = true;
		for (const source of this.sources) source.rest?.();
	}

	resume(): void {
		this.isResting = false;
		for (const source of this.sources) source.resume?.();
	}

	close(): void {
		this.isClosed = true;
		for (const source of this.sources.splice(0)) source.close();
	}
}
