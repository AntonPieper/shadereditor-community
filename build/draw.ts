// Drawing a shader: its pictures and the file a browser runs, written to the site.
import type { Job, RunFile } from '../format/run.ts';
import type { Entry } from '../format/site.ts';
import type { PreparedShader } from './candidates.ts';
import { Refusal, standInPictures, takePictures } from './checks.ts';
import { Timeout, type Chrome } from './chrome.ts';
import { groupsOf, usedUniforms } from './groups.ts';
import type { Site } from './site.ts';
import { firstLine, messageOf } from './text.ts';

/** What drawing gives an entry. */
export interface Drawing extends Pick<Entry, 'passes' | 'picture' | 'square' | 'run'> {
	/** From the code: all but `wallpaper`. */
	groups: Entry['groups'];
	/** The wallpaper rule does not object. */
	calm: boolean;
	/** The author's picture that stands in, by its path: the build could not draw the shader. */
	own?: string;
}

/** Why there is no drawing. */
export type Undrawn =
	/** What the shader does; `hung` when it does not finish. */
	| { refused: string; hung: boolean }
	/** It could not be drawn for a reason that is not the shader's: Chrome died twice. */
	| { unfinished: string };

/** How a shader that cannot be drawn in time is taken after all; said with the refusal. */
const CURE = "; a shader the build cannot draw in time is taken with a picture of yours: give it a folder with a main.frag and show the picture first in the folder's README.md, as ![](picture.png), a PNG, JPEG or WebP of at least 144x144";

/**
 * Draw a shader. `file` is what its files are called. One that does not finish is taken with the author's own picture, if
 * it brings a good one and its programs are built; the build's own picture wins whenever it can be made.
 */
export async function draw(shader: Pick<PreparedShader, 'load'> & Partial<Pick<PreparedShader, 'own'>>, file: string, chrome: Chrome, site: Site): Promise<Drawing | Undrawn> {
	const drawn = await attempt(async () => {
		const { portrait, square } = await takePictures(chrome, shader.load.job, readsTouch(shader));
		return write(shader, file, site, portrait, square);
	});
	if (!('refused' in drawn) || !drawn.hung) return drawn;
	// A library's demo: no picture of its author stands in for it.
	if (!('own' in shader)) return drawn;
	const { own } = shader;
	if (!own) return { refused: `${drawn.refused}${CURE}`, hung: true };
	if ('problem' in own) return { refused: `${drawn.refused}, and your picture cannot stand in (${own.problem})`, hung: true };
	const stood = await attempt(async () => {
		const pictures = await standInPictures(chrome, shader.load.job, own);
		return 'problem' in pictures ? pictures : { ...write(shader, file, site, pictures.portrait, pictures.square), own: own.path };
	});
	if ('problem' in stood) return { refused: `${drawn.refused}, and your picture cannot stand in (${own.path}: ${stood.problem})`, hung: true };
	if (!('refused' in stood)) return stood;
	// What is wrong with its code, or its programs are not built in time either.
	return { refused: stood.hung ? `${drawn.refused}, and its programs alone are not built in time, so no picture can stand in` : stood.refused, hung: true };
}

/** Once more in a fresh Chrome if it fails for a reason that is not the shader's. */
async function attempt<Result>(work: () => Promise<Result>): Promise<Result | Undrawn> {
	let fault: unknown;
	for (let count = 1; count <= 2; count++) {
		try {
			return await work();
		} catch (thrown) {
			if (thrown instanceof Refusal) return { refused: thrown.message, hung: false };
			if (thrown instanceof Timeout) {
				return { refused: `does not finish: ${thrown.message}`, hung: true };
			}
			fault = thrown;
		}
	}
	return { unfinished: firstLine(messageOf(fault)) };
}

function usesOf({ load }: Pick<PreparedShader, 'load'>): Set<string> {
	return new Set([...usedUniforms(load.code), ...load.words.map(word => `input ${word}`)]);
}

const groupsFor = (shader: Pick<PreparedShader, 'load'>): Entry['groups'] => groupsOf(usesOf(shader), shader.load.framePasses);

const readsTouch = (shader: Pick<PreparedShader, 'load'>): boolean => groupsFor(shader).includes('touch');

/** Write the pictures and the run file, and say what of the shader goes into its entry. */
function write(shader: Pick<PreparedShader, 'load'>, file: string, site: Site, portrait: Buffer, square: Buffer): Drawing {
	const { job, framePasses } = shader.load;
	const drawing = {
		groups: groupsFor(shader),
		calm: isCalm(usesOf(shader)),
		passes: framePasses,
		picture: `pictures/${file}.webp`,
		square: `pictures/${file}-sq.webp`,
		run: `runs/${file}.json`,
	};
	site.write(drawing.picture, portrait);
	site.write(drawing.square, square);
	site.write(drawing.run, runFile(job));
	return drawing;
}

/** The file of runs/ a browser draws a shader from. */
export function runFile({ plan, pictures }: Job): string {
	const file: RunFile = { version: 5, plan, pictures };
	return `${JSON.stringify(file)}\n`;
}

/** Whether the rule for a `wallpaper` (FORMAT.md) does not object: no camera, no microphone. */
function isCalm(uses: ReadonlySet<string>): boolean {
	return !uses.has('cameraBack') && !uses.has('cameraFront') && !uses.has('micAmplitude') && !uses.has('input microphoneSamples') && !uses.has('input playbackSamples');
}
