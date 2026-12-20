// Drawing a shader: its checks, its pictures and the file a browser runs, written to the site.
import type { Job, RunFile } from '../format/run.ts';
import type { Entry } from '../format/site.ts';
import type { PreparedShader } from './candidates.ts';
import { CHECKED_FRAMES, inspect, Refusal, takePictures, type Inspection } from './checks.ts';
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
}

/** Why there is no drawing. */
export type Undrawn =
	/** What the shader does; `hung` when it does not finish. */
	| { refused: string; hung: boolean }
	/** It could not be drawn for a reason that is not the shader's: Chrome died twice. */
	| { unfinished: string };

/** Draw a shader, with a fresh Chrome once more if it fails for a reason that is not the shader's. `file` is what its files are called. */
export async function draw(shader: PreparedShader, file: string, chrome: Chrome, site: Site): Promise<Drawing | Undrawn> {
	let fault: unknown;
	for (let attempt = 1; attempt <= 2; attempt++) {
		try {
			return await drawOnce(shader, file, chrome, site);
		} catch (thrown) {
			if (thrown instanceof Refusal) return { refused: thrown.message, hung: false };
			if (thrown instanceof Timeout) {
				const limit = thrown.message.replace('did not finish ', '');
				return { refused: `much too heavy: it does not finish drawing ${CHECKED_FRAMES} small pictures ${limit}; on a phone it would hang`, hung: true };
			}
			fault = thrown;
		}
	}
	return { unfinished: firstLine(messageOf(fault)) };
}

async function drawOnce({ load }: PreparedShader, file: string, chrome: Chrome, site: Site): Promise<Drawing> {
	const { job, lineMaps, framePasses } = load;
	const uses = usedUniforms(load.code);
	const groups = groupsOf(uses, framePasses);
	const drawable = { job, lineMaps, usesTouch: groups.includes('touch') };
	const inspection = await inspect(chrome, drawable);
	const { portrait, square } = await takePictures(chrome, drawable, inspection.at);
	const drawing = {
		groups,
		calm: isCalm(uses, framePasses, inspection),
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
export function runFile({ passes, order, entry, images }: Job): string {
	const file: RunFile = { version: 1, passes, order, entry, images };
	return `${JSON.stringify(file)}\n`;
}

const MOST_WALLPAPER_PASSES = 4;

/**
 * Whether the rule for a `wallpaper` (FORMAT.md) does not object: no camera and no microphone; it shows
 * something with no finger on it, and a finger does not change the picture much; and it is cheap, which cannot
 * be measured here (README.md, BUILD.md), so it is told by what it asks of the phone every frame: its passes.
 */
function isCalm(uses: ReadonlySet<string>, framePasses: number, { restShows, touchDriven }: Inspection): boolean {
	const watches = uses.has('cameraBack') || uses.has('cameraFront') || uses.has('micAmplitude');
	return !watches && restShows && !touchDriven && framePasses <= MOST_WALLPAPER_PASSES;
}
