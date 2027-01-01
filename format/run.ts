// What a browser draws a shader from (FORMAT.md, runs/): the app's own plan of it, with includes expanded and directives
// read, and its pictures. The app's loader makes the plan (java/reader) and the app's engine reads it back
// (java/page); its fields are those of the app's record RenderPlan, which nothing in TypeScript looks into but the
// text of its programs.

export type Size = [width: number, height: number];

/** The app's RenderPlan, by the names of its fields. */
export interface Plan {
	programs: { file: string; lines: string[]; vertex?: { lines: string[] } | null; asks?: { what: string }[] }[];
	passes: { inputs: { source: { word: string | null } }[]; keep?: object | null }[];
	/** `#pragma se sound`: what makes its own sound. */
	sound?: object | null;
}

/** A file that an input reads: a PNG, JPEG or OpenEXR picture, or a text (`as=text`), its bytes in base64. */
export interface Picture {
	path: string;
	mime: 'image/png' | 'image/jpeg' | 'image/x-exr' | 'text/plain';
	b64: string;
}

/** Everything it takes to draw a shader. */
export interface Job {
	plan: Plan;
	pictures: Picture[];
}

/** A file of runs/. */
export interface RunFile extends Job {
	version: 5;
}
