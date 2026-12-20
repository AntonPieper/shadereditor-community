// Runs the shader of a stage: loads the player and the shader's file after the first tap, and says why it ended.
import type { RunFile } from '../../../format/run.ts';
import type { Ending } from '../../../gallery/player.ts';
import { TOP } from '../addresses.ts';

type Player = typeof import('../../../gallery/player.ts');

const ENDED: Record<Ending | 'file', string> = {
	none: 'This browser cannot run it: it has no WebGL 2. The picture shows how it looks.',
	compile: 'It does not run on this device: its graphics driver refuses the code. The picture shows how it looks.',
	lost: 'It stopped because the graphics driver gave up on it. The picture shows how it looks.',
	heavy: 'It is too heavy for this device and was stopped. The picture shows how it looks.',
	file: 'It could not be loaded. Check your connection, then run it again.',
};

/** The player and all it imports. */
const PLAYER = ['player.js', 'fingers.js', 'quality.js', ...['camera', 'engine', 'names', 'pace', 'painter', 'pass', 'phone', 'program', 'rotation', 'samplers', 'sensing', 'shader', 'targets', 'textures', 'uniforms', 'values'].map(name => `engine/${name}.js`)];

async function load(address: string): Promise<Response> {
	const answer = await fetch(address);
	if (!answer.ok) throw new Error(`${address}: ${answer.status}`);
	return answer;
}

let player: Player | null = null;   // not there until a first shader was run

/**
 * The player, loaded when the first shader is run. A browser never asks again for a module that once failed to
 * load, so the files are fetched first: only when all of them are there are they imported, from its cache.
 */
async function loadPlayer(): Promise<Player> {
	if (!player) {
		await Promise.all(PLAYER.map(async rel => (await load(TOP + rel)).arrayBuffer()));
		const address = `${TOP}player.js`;
		player = await import(/* @vite-ignore */ address) as Player;
	}
	return player;
}

export interface RunOptions {
	/** The address of the shader's file in runs/. */
	file: string;
	/** It reads a finger. */
	touch: boolean;
	/** It reads the motion of the phone. */
	motion: boolean;
	/** It runs. */
	began(): void;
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

/** Run a shader on a stage; what ran before is ended. */
export async function run(stage: HTMLElement, { file, touch, motion, began, ended }: RunOptions): Promise<void> {
	halt();
	const allowed = motion ? askForMotion() : undefined;
	const mine = current = { stage, ended };
	stage.dataset.state = 'starting';
	let job: RunFile;
	let loaded: Player;
	try {
		[job, loaded] = await Promise.all([jobs.get(file) ?? load(file).then(answer => answer.json() as Promise<RunFile>), loadPlayer()]);
		if (job.version !== 1) throw new Error(`${file} is of version ${String(job.version)}`);
	} catch {
		if (mine === current) finish(ENDED.file);
		return;
	}
	if (mine !== current) return;   // left or stopped meanwhile
	jobs.set(file, job);
	began();
	await loaded.start(stage, job, { touch, allowed, ended: why => finish(ENDED[why]) });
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
