// Runs the shader of a stage: loads the player and the app's engine, then the shader's file after the first tap, and
// says why it ended.
import type { RunFile } from '../../../format/run.ts';
import type { AppModule } from '../../../gallery/engine.ts';
import type { Ending } from '../../../gallery/player.ts';
import { TOP } from '../addresses.ts';

type Player = typeof import('../../../gallery/player.ts');

const ENDED: Record<Ending | 'file', string> = {
	none: 'This browser cannot run it: it has no WebGL 2. The picture shows how it looks.',
	refused: 'Your browser has stopped 3D graphics on this page after a shader hung: wait a few minutes or restart the browser, then run it again. The picture shows how it looks.',
	compile: 'It does not run on this device: its graphics driver refuses the code. The picture shows how it looks.',
	lost: 'It stopped because the graphics driver gave up on it. The picture shows how it looks.',
	size: 'It stopped: this device cannot draw it as large as it is here. The picture shows how it looks.',
	heavy: 'It is too heavy for this device and was stopped. The picture shows how it looks.',
	file: 'It could not be loaded. Check your connection, then run it again.',
};

/** The player and all it imports. */
const PLAYER = ['player', 'fingers', 'places', 'quality', 'engine', 'gl', 'senses', 'sensors', 'rotation', 'face'].map(name => `${name}.js`);

async function load(address: string): Promise<Response> {
	const answer = await fetch(address);
	if (!answer.ok) throw new Error(`${address}: ${answer.status}`);
	return answer;
}

let player: Player | null = null;   // there once a shader was run
let loading: Promise<[Player, AppModule]> | null = null;

/**
 * The player and the app's engine, whose file has this name. A browser never asks again for a module that once failed
 * to load, so the files are fetched first: only when all of them are there are they imported, from its cache.
 */
function loadPlayer(engine: string): Promise<[Player, AppModule]> {
	const files = async (): Promise<[Player, AppModule]> => {
		await Promise.all([...PLAYER, engine].map(async rel => (await load(TOP + rel)).arrayBuffer()));
		return Promise.all(['player.js', engine].map(rel => import(/* @vite-ignore */ TOP + rel))) as Promise<[Player, AppModule]>;
	};
	loading ??= files().catch(thrown => {
		loading = null;   // the next tap tries again
		throw thrown;
	});
	return loading;
}

/** Load what runs a shader while the visitor looks at the picture, unless they asked to save data. */
export function prepare(engine: string): void {
	if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
	const begin = (): void => void loadPlayer(engine).catch(() => { /* the tap tells */ });
	const whenIdle = (): void => void ('requestIdleCallback' in window ? requestIdleCallback(begin) : setTimeout(begin));
	if (document.readyState === 'complete') whenIdle();
	else addEventListener('load', whenIdle, { once: true });
}

export interface RunOptions {
	/** The address of the shader's file in runs/. */
	file: string;
	/** The name of the engine's file. */
	engine: string;
	/** It reads a finger. */
	touch: boolean;
	/** It reads the motion of the phone. */
	motion: boolean;
	/** It runs. */
	began(): void;
	/** It has a sound of its own. */
	sound: boolean;
	/** Whether that is heard now; null when it cannot be made here. */
	sounds(isHeard: boolean | null): void;
	/** It runs, but cannot hear. */
	deaf(): void;
	/** It hears the microphone where the app hears what the phone plays. */
	standsIn(): void;
	/** It runs, but no motion sensor answers. */
	unmoved(): void;
	/** It is over, whoever ended it; with a sentence when it ended by itself. */
	ended(why: string): void;
}

const jobs = new Map<string, RunFile>();
let current: { stage: HTMLElement; ended(why: string): void } | null = null;

/** iOS lets the motion of the phone be read once it was asked, and asks only inside a tap: before anything is loaded. */
function askForMotion(): Promise<boolean> {
	const event = (window as { DeviceMotionEvent?: { requestPermission?(): Promise<string> } }).DeviceMotionEvent;
	return event?.requestPermission ? event.requestPermission().then(answer => answer === 'granted', () => false) : Promise.resolve(true);
}

/** A browser lets a page be heard once this was asked inside a tap: before anything is loaded. Some know no sound, or give none. */
function openSpeaker(): AudioContext | undefined {
	try {
		const speaker = new AudioContext({ latencyHint: 'interactive' });
		// Safari counts only this, not that it was made in the tap.
		speaker.resume().catch(() => { /* it stays silent, which is told */ });
		return speaker;
	} catch {
		return undefined;
	}
}

/** A shader that is built within this many ms is given longer before the sign of its preparing is shown. */
const QUICK = 200;

/** Run a shader on a stage; what ran before is ended. */
export async function run(stage: HTMLElement, { file, engine, touch, motion, sound, began, sounds, deaf, standsIn, unmoved, ended }: RunOptions): Promise<void> {
	halt();
	const allowed = motion ? askForMotion() : undefined;
	const speaker = sound ? openSpeaker() : undefined;
	const mine = current = { stage, ended };
	const since = performance.now();
	delete stage.dataset.quick;
	stage.dataset.state = 'starting';
	// The sign itself is drawn by the style sheet; these are its words, for who does not see it.
	stage.querySelector('.sign')?.replaceChildren('Preparing the shader');
	let job: RunFile;
	let module: AppModule;
	try {
		[job, [player, module]] = await Promise.all([jobs.get(file) ?? load(file).then(answer => answer.json() as Promise<RunFile>), loadPlayer(engine)]);
		if (job.version !== 5) throw new Error(`${file} is of version ${String(job.version)}`);
	} catch {
		void speaker?.close();
		if (mine === current) finish(ENDED.file);
		return;
	}
	if (mine !== current) {   // left or stopped meanwhile
		void speaker?.close();
		return;
	}
	jobs.set(file, job);
	began();
	const built = (): void => {
		if (performance.now() - since < QUICK) stage.dataset.quick = '';
	};
	await player.start(stage, job, {
		module, touch, allowed, built, speaker,
		sounds: isHeard => { if (mine === current) sounds(isHeard); },
		deaf: () => { if (mine === current) deaf(); },
		standsIn: () => { if (mine === current) standsIn(); },
		unmoved: () => { if (mine === current) unmoved(); },
		ended: why => finish(ENDED[why]),
	});
}

/** Let the shader's own sound be heard, or not: from a tap. */
export function setAudible(isAudible: boolean): void {
	player?.setAudible(isAudible);
}

function finish(why: string): void {
	const over = current;
	current = null;
	if (!over) return;
	over.stage.dataset.state = 'still';
	over.ended(why);
}

/** End what runs or is about to, if anything does. */
export function halt(): void {
	player?.stop();
	finish('');
}

// A page that is kept for the way back keeps nothing running.
addEventListener('pagehide', halt);
