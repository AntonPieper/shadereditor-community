// The phone that the app's engine believes to run on. It says which sensors a shader needs; what a browser has of them
// is opened then (sources/) and told in Android's units and axes, and closed when the engine lets go of it. Until a
// source speaks, and where there is none, the phone is held still at a reading angle, facing north.
import type { AppEngine } from './engine.ts';
import { drawFace } from './face.ts';
import type { Gl } from './gl.ts';
import { ACCELEROMETER, GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LIGHT, LINEAR_ACCELERATION, MAGNETIC_FIELD, PRESSURE, PROXIMITY, ROTATION_VECTOR } from './sensors.ts';
import { fieldOf, vectorOf } from './rotation.ts';

export interface Source {
	/** Let go of everything. */
	close(): void;
	/** The page is hidden / shown again. */
	rest?(): void;
	resume?(): void;
	/** Before each frame. */
	update?(): void;
}

const HALF = Math.SQRT1_2;
/** Held at half a right angle. The rows are east, north and up (rotation.ts). */
const HELD = [1, 0, 0, 0, HALF, -HALF, 0, HALF, HALF];

/** What the sensors of the phone at rest say: m/s², µT, lux, hPa and cm. */
const AT_REST: Record<number, number[]> = {
	[ACCELEROMETER]: [0, 6.9, 6.9],
	[GRAVITY]: [0, 6.9, 6.9],
	[LINEAR_ACCELERATION]: [0, 0, 0],
	[MAGNETIC_FIELD]: fieldOf(HELD),
	[GYROSCOPE]: [0, 0, 0],
	[LIGHT]: [400],
	[PRESSURE]: [1013],
	[PROXIMITY]: [5],
	[ROTATION_VECTOR]: vectorOf(HELD),
	[GAME_ROTATION_VECTOR]: vectorOf(HELD),
};

/** Of most phones. */
const SOUND_RATE = 48_000;

const MOTION = [ACCELEROMETER, GYROSCOPE, GRAVITY, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR, GAME_ROTATION_VECTOR];

interface SensesOptions {
	isLive: boolean;
	speaker?: AudioContext;
	allowed?: Promise<boolean>;
	deaf?(): void;
	standsIn?(): void;
	unmoved?(): void;
}

/** How long a phone's sensors may take to say their first, in ms. */
const FIRST_READING = 2000;

export class Senses {
	/** Who is told; set before a shader is shown. */
	engine!: AppEngine;
	private readonly gl: WebGL2RenderingContext;
	private readonly names: Gl;
	private readonly options: SensesOptions;
	/** What the engine asked for and has not let go of, by its name. */
	private readonly sources = new Map<string, Slot>();
	private readonly sensors = new Set<number>();
	private isResting = document.hidden;
	/** The camera's picture, once there is one; until then a drawn face. */
	private video: HTMLVideoElement | null = null;
	private face: HTMLCanvasElement | null = null;
	/** The texture that has the face already. */
	private faceIn = 0;
	private isCameraOpen = false;
	/** Once asked: the engine asks in every frame of a shader with a sound. */
	private rate = 0;

	constructor(gl: WebGL2RenderingContext, names: Gl, options: SensesOptions) {
		this.gl = gl;
		this.names = names;
		this.options = options;
	}

	/** The part of site.Page that is about the phone. */
	asked() {
		return {
			watchSensor: (type: number) => this.watchSensor(type),
			leaveSensor: (type: number) => this.leaveSensor(type),
			watch: (what: string) => this.watch(what),
			leave: (what: string) => this.close(what),
			soundRate: () => this.rate ||= this.options.speaker ? this.options.speaker.sampleRate : this.options.isLive ? soundRate() : SOUND_RATE,
			openCamera: (isFront: boolean) => this.openCamera(isFront),
			closeCamera: () => this.closeCamera(),
			drawCamera: (texture: number) => this.drawCamera(texture),
			cameraWidth: () => this.picture().width,
			cameraHeight: () => this.picture().height,
		};
	}

	private watchSensor(type: number): Float32Array {
		this.sensors.add(type);
		if (MOTION.includes(type)) this.openMotion();
		return new Float32Array(AT_REST[type] ?? []);
	}

	private openMotion(): void {
		this.open('motion', async () => {
			if (!await (this.options.allowed ?? true)) {
				this.options.unmoved?.();
				return null;
			}
			const { open } = await import('./sources/motion.ts');
			let hasAnswered = false;
			const source = open(this.engine, this.sensors, () => { hasAnswered = true; });
			const timer = setTimeout(() => { if (!hasAnswered && !document.hidden) this.options.unmoved?.(); }, FIRST_READING);
			return { ...source, close: () => { clearTimeout(timer); source.close(); } };
		});
	}

	private leaveSensor(type: number): void {
		this.sensors.delete(type);
		if (!MOTION.some(other => this.sensors.has(other))) this.close('motion');
	}

	private watch(what: string): void {
		const { engine } = this;
		switch (what) {
			case 'playback':
				if (this.options.isLive) this.options.standsIn?.();
				break;
			case 'night':
				engine.night(true);
				this.open(what, async () => watchNight(engine));
				break;
			case 'battery':
				engine.battery(70, false);
				this.open(what, async () => (await import('./sources/battery.ts')).open(engine));
				break;
			case 'microphone':
				this.open(what, async () => (await import('./sources/microphone.ts')).open(engine).catch(thrown => {
					this.options.deaf?.();
					throw thrown;
				}));
		}
	}

	/** A new size closes the camera and opens it again at once: it goes on. */
	private openCamera(isFront: boolean): void {
		this.isCameraOpen = true;
		this.faceIn = 0;
		this.open('camera', async () => (await import('./sources/camera.ts')).open(isFront, video => { this.video = video; this.faceIn = 0; }));
	}

	private closeCamera(): void {
		this.isCameraOpen = false;
		queueMicrotask(() => { if (!this.isCameraOpen) this.close('camera'); });
	}

	private picture(): { width: number; height: number } {
		const { video } = this;
		if (this.hasVideo(video)) return { width: video.videoWidth, height: video.videoHeight };
		return this.face ??= drawFace();
	}

	private hasVideo(video: HTMLVideoElement | null): video is HTMLVideoElement {
		return video !== null && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
	}

	private drawCamera(texture: number): void {
		const { gl, video } = this;
		const isLive = this.hasVideo(video);
		if (!isLive && this.faceIn === texture) return;
		gl.bindTexture(gl.TEXTURE_2D, this.names.texture(texture));
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, isLive ? video : this.face ??= drawFace());
		this.faceIn = isLive ? 0 : texture;
	}

	private open(what: string, load: () => Promise<Source | null>): void {
		if (!this.options.isLive || this.sources.has(what)) return;
		this.sources.set(what, new Slot(load, this.isResting));
	}

	close(what?: string): void {
		for (const [name, slot] of this.sources) {
			if (what !== undefined && name !== what) continue;
			this.sources.delete(name);
			slot.close();
		}
	}

	update(): void {
		for (const { source } of this.sources.values()) source?.update?.();
	}

	rest(): void {
		this.isResting = true;
		for (const slot of this.sources.values()) slot.rest();
	}

	resume(): void {
		if (!this.isResting) return;
		this.isResting = false;
		for (const slot of this.sources.values()) slot.resume();
	}
}

/** A source that may still be on its way; none is sent for while the page is hidden. One that is refused, or not there, never comes. */
class Slot {
	source: Source | null = null;
	private readonly load: () => Promise<Source | null>;
	private isLoading = false;
	private isClosed = false;
	private isResting: boolean;

	constructor(load: () => Promise<Source | null>, isResting: boolean) {
		this.load = load;
		this.isResting = isResting;
		if (!isResting) this.begin();
	}

	private begin(): void {
		this.isLoading = true;
		this.load().then(source => {
			if (this.isClosed) return source?.close();
			this.source = source;
			if (this.isResting) source?.rest?.();
		}).catch(() => { /* the phone at rest stays */ });
	}

	close(): void {
		this.isClosed = true;
		this.source?.close();
	}

	rest(): void {
		this.isResting = true;
		this.source?.rest?.();
	}

	resume(): void {
		this.isResting = false;
		if (this.isLoading) this.source?.resume?.();
		else this.begin();
	}
}

/** What a microphone gives here a second, as sources/microphone.ts opens it. */
function soundRate(): number {
	try {
		const context = new AudioContext();
		void context.close();
		return context.sampleRate;
	} catch {
		return SOUND_RATE;   // it knows no sound, or gives none
	}
}

/** Whether the browser is set to dark. */
function watchNight(engine: AppEngine): Source {
	const dark = matchMedia('(prefers-color-scheme: dark)');
	const tell = (): void => engine.night(dark.matches);
	dark.addEventListener('change', tell);
	tell();
	return { close: () => dark.removeEventListener('change', tell) };
}
