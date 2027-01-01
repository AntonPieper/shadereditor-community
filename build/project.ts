// What a shader is, and which files belong to it: the app's own loader says so (loader.ts). What is added here is the
// site's: its files are read through a Sandbox, all of them together have a size, and a picture is
// looked at before anybody decodes it, which the app does when it draws.
import type { Job } from '../format/run.ts';
import { pictureSize } from './contents.ts';
import type { FileAnswer, Files, Loader, LoadError, Refused, Told } from './loader.ts';
import type { Sandbox } from './sandbox.ts';
import { messageOf } from './text.ts';

/** What a whole shader may hold. */
export const SHADER_BYTES = 4 * 1024 * 1024;

/** The most pixels a picture may have (the app's ProjectLimits). */
export const PICTURE_PIXELS = 4096 * 4096;

/** A shader that is valid as far as files go. */
export interface LoadedShader {
	errors?: undefined;
	/** Everything it is made of, transitively, by its path in the folder: includes, passes, pictures, its libraries whole. */
	files: Map<string, Buffer>;
	/** The most files of a ZIP that the app opens. */
	mostFiles: number;
	/** The code of all programs, includes in it and comments left out. */
	code: string;
	/** What it reads that the app makes a texture of. */
	words: string[];
	job: Job;
	/** How many passes are drawn in each frame. */
	framePasses: number;
	/** What the app warns of, though it runs. */
	warnings: LoadError[];
}

/** Load the shader whose running file is `entry`: "Ink/main.frag". */
export async function loadShader(loader: Loader, sandbox: Sandbox, entry: string): Promise<LoadedShader | Refused> {
	const files = new ShaderFiles(sandbox);
	const told = await loader.read(entry, files);
	if (files.areTooLarge) return refused([{ file: entry, line: 0, message: `the files of the shader together are larger than ${SHADER_BYTES >> 20} MiB` }]);
	if (told.errors) return told;
	const errors = pictureErrors(told, files);
	if (errors.length) return refused(errors);
	return {
		files: new Map([...told.files.map(rel => files.named(rel)), ...Object.entries(told.manifests).map(([rel, text]): [string, Buffer] => [rel, Buffer.from(text)])]),
		mostFiles: told.mostFiles,
		code: told.code,
		words: told.words,
		job: {
			plan: told.plan,
			pictures: told.pictures.map(picture => ({ ...picture, b64: files.bytesOf(picture.path).toString('base64') })),
		},
		framePasses: told.framePasses,
		warnings: told.warnings,
	};
}

const refused = (errors: LoadError[]): Refused => ({ errors, count: errors.length });

/** What the loader read of one shader. It asks for a path in NFC, whatever the name on the disk is. */
class ShaderFiles implements Files {
	areTooLarge = false;
	private readonly sandbox: Sandbox;
	/** By the path that was asked for: the one in the folder, and what is in it. */
	private readonly files = new Map<string, [string, Buffer]>();
	private bytes = 0;

	constructor(sandbox: Sandbox) {
		this.sandbox = sandbox;
	}

	read(rel: string): FileAnswer {
		const known = this.files.get(rel);
		if (known) return known[1];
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

	list(rel: string): FileAnswer {
		try {
			const found = this.sandbox.find(rel);
			if (found === null || this.sandbox.kind(found) !== 'folder') return null;
			return Buffer.from(this.sandbox.list(found).map(name => `${name}${this.sandbox.kind(`${found}/${name}`) === 'folder' ? '/' : ''}\0`).join(''));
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

/** What the app says when it decodes the pictures (DecodedImages, PlanBindings), where it says it. */
function pictureErrors({ pictures, pictureUses }: Told, files: ShaderFiles): LoadError[] {
	const errors: LoadError[] = [];
	for (const { path, mime } of pictures) {
		// These two the app's own reader has, in the loader and in the page.
		if (mime === 'text/plain' || mime === 'image/x-exr') continue;
		const uses = pictureUses.filter(use => use.path === path);
		const report = (use: Told['pictureUses'][number] | undefined, message: string): void => {
			errors.push({ file: use?.file ?? null, line: use?.line ?? 0, message });
		};
		const size = pictureSize(mime, files.bytesOf(path));
		if (!size || !size[0] || !size[1]) {
			report(uses[0], `Cannot decode ${path}, it is not a PNG, JPEG or OpenEXR image`);
			continue;
		}
		const [width, height] = size;
		const pixels = width * height;
		if (pixels > PICTURE_PIXELS) report(uses[0], `${path} has ${pixels} pixels, more than the limit of ${PICTURE_PIXELS}`);
		else if (width !== 6 * height) {
			const asCube = uses.find(use => use.cube);
			if (asCube) report(asCube, `${path} is ${width}x${height}, but a samplerCube reads a strip of six square faces, six times as wide as high`);
		}
	}
	return errors;
}
