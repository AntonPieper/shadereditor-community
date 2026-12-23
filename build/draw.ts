// Drawing a shader: its checks, its pictures and the file a browser runs, written to the site.
import type { Job, RunFile } from '../format/run.ts';
import type { Entry } from '../format/site.ts';
import type { PreparedShader } from './candidates.ts';
import { inspect, Refusal, takePictures, type Inspection } from './checks.ts';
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
	/** Only so many of its first seconds were looked at. */
	onlySeconds?: number;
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
				return { refused: `does not finish: the few small pictures the checks look at, its first second or two, are not drawn ${limit}`, hung: true };
			}
			fault = thrown;
		}
	}
	return { unfinished: firstLine(messageOf(fault)) };
}

async function drawOnce({ load }: PreparedShader, file: string, chrome: Chrome, site: Site): Promise<Drawing> {
	const { job, framePasses } = load;
	const uses = usedUniforms(load.code);
	const groups = groupsOf(uses, framePasses);
	const drawable = { job, usesTouch: groups.includes('touch') };
	const inspection = await inspect(chrome, drawable);
	const { portrait, square } = await takePictures(chrome, drawable, inspection.at);
	const drawing = {
		groups,
		calm: isCalm(uses, inspection),
		onlySeconds: inspection.onlySeconds,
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
	const file: RunFile = { version: 2, plan, pictures };
	return `${JSON.stringify(file)}\n`;
}

/** Whether the rule for a `wallpaper` (FORMAT.md) does not object: no camera, no microphone, and something shown with no finger on it. */
function isCalm(uses: ReadonlySet<string>, { restShows }: Inspection): boolean {
	const watches = uses.has('cameraBack') || uses.has('cameraFront') || uses.has('micAmplitude');
	return !watches && restShows;
}
