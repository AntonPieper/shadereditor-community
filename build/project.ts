// What a shader is, and which files belong to it: the app's own loader says so (loader.ts). What is added here is the
// site's: its files are read through a Sandbox, all of them together have a size, and a picture is
// looked at before anybody decodes it, which the app does when it draws.
import path from 'node:path';
import type { Image, Job, Pass } from '../format/run.ts';
import { pictureSize } from './contents.ts';
import type { FileAnswer, Loader, LoadError, Refused, Stretch, Told } from './loader.ts';
import type { Sandbox } from './sandbox.ts';
import { messageOf } from './text.ts';

/** What a whole shader may hold. */
export const SHADER_BYTES = 4 * 1024 * 1024;

/** The most pixels a picture may have (the app's ProjectLimits). */
const PICTURE_PIXELS = 4096 * 4096;

/** For every pass, by its id, where each line of its source comes from: "Ink/main.frag:3". */
export type LineMaps = Map<string, string[]>;

/** A shader that is valid as far as files go. */
export interface LoadedShader {
	errors?: undefined;
	/** Everything it is made of, transitively, by its path in the folder: includes, passes, pictures. */
	files: Map<string, Buffer>;
	/** The code of all passes, includes in it and comments left out. */
	code: string;
	job: Job;
	lineMaps: LineMaps;
	/** How many passes are drawn in each frame. */
	framePasses: number;
}

/** Load the shader whose running file is `entry`: "Ink/main.frag". */
export async function loadShader(loader: Loader, sandbox: Sandbox, entry: string): Promise<LoadedShader | Refused> {
	const files = new ShaderFiles(sandbox);
	const told = await loader.read(entry, rel => files.read(rel));
	if (files.areTooLarge) return refused([{ file: entry, line: 0, message: `the files of the shader together are larger than ${SHADER_BYTES >> 20} MiB` }]);
	if (told.errors) return told;
	const errors = pictureErrors(told, files);
	if (errors.length) return refused(errors);
	return {
		files: new Map(told.files.map(rel => files.named(rel))),
		code: told.passes.map(({ code }) => code).join('\n'),
		job: jobOf(told, files),
		lineMaps: new Map(told.passes.map(({ pass, places }) => [pass.id, places.flatMap(describeLines)])),
		framePasses: told.order.length,
	};
}

const refused = (errors: LoadError[]): Refused => ({ errors, count: errors.length });

/** What the loader read of one shader. It asks for a path in NFC, whatever the name on the disk is. */
class ShaderFiles {
	areTooLarge = false;
	private readonly sandbox: Sandbox;
	/** By the path that was asked for: the one in the folder, and what is in it. */
	private readonly files = new Map<string, [string, Buffer]>();
	private bytes = 0;

	constructor(sandbox: Sandbox) {
		this.sandbox = sandbox;
	}

	read(rel: string): FileAnswer {
		try {
			const found = this.sandbox.find(rel);
			if (found === null || this.sandbox.kind(found) !== 'file') return null;
			this.bytes += this.sandbox.size(found);
			this.areTooLarge ||= this.bytes > SHADER_BYTES;
			if (this.areTooLarge) return { failed: 'the shader is too large' };
			const bytes = this.sandbox.bytes(found);
			this.files.set(rel, [found, bytes]);
			return bytes;
		} catch (thrown) {
			return { failed: messageOf(thrown) };
		}
	}

	/** A file that was read: its path in the folder, and what is in it. */
	named(rel: string): [string, Buffer] {
		const file = this.files.get(rel);
		if (!file) throw new Error(`${rel} was not read`);
		return file;
	}

	bytesOf(rel: string): Buffer {
		return this.named(rel)[1];
	}
}

/** The order of the fields is the order in the files of runs/. */
function jobOf({ passes, order, entry, pictures }: Told, files: ShaderFiles): Job {
	const images = pictures.map(({ ref, mime }): [string, Image] => [ref, { b64: files.bytesOf(ref).toString('base64'), mime }]);
	return {
		passes: passes.map(({ pass: { id, ...rest } }): Pass => ({ id, name: nameOf(id), ...rest })),
		order,
		entry,
		images: Object.fromEntries(images),
	};
}

/** What a message calls a pass. */
function nameOf(rel: string): string {
	const base = path.posix.basename(rel);
	return base === 'main.frag' ? `${path.posix.dirname(rel)}/main.frag` : base;
}

function describeLines([file, line, count]: Stretch): string[] {
	return Array.from({ length: count }, (_, index) => file === null ? 'generated' : `${file}:${line + index}`);
}

/** What the app says when it decodes the pictures (DecodedImages, PlanBindings), where it says it. */
function pictureErrors({ pictures, pictureUses }: Told, files: ShaderFiles): LoadError[] {
	const errors: LoadError[] = [];
	for (const { ref, mime } of pictures) {
		const uses = pictureUses.filter(use => use.ref === ref);
		const report = (use: Told['pictureUses'][number] | undefined, message: string): void => {
			errors.push({ file: use?.file ?? null, line: use?.line ?? 0, message });
		};
		const size = pictureSize(mime, files.bytesOf(ref));
		if (!size || !size[0] || !size[1]) {
			report(uses[0], `Cannot decode ${ref}, it is not a PNG or JPEG image`);
			continue;
		}
		const [width, height] = size;
		const pixels = width * height;
		if (pixels > PICTURE_PIXELS) report(uses[0], `${ref} has ${pixels} pixels, more than the limit of ${PICTURE_PIXELS}`);
		else if (width !== 6 * height) {
			const asCube = uses.find(use => use.cube);
			if (asCube) report(asCube, `${ref} is ${width}x${height}, but a samplerCube reads a strip of six square faces, six times as wide as high`);
		}
	}
	return errors;
}
