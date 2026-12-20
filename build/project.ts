// What a shader is, and which files belong to it: the project format of the app
// (docs/project-mode/SPEC.md) read from an author's folder. Rules and wording follow the app. Reads go
// through a Sandbox; limits are the app's (ProjectLimits) plus a size for the whole shader.
import path from 'node:path';
import type { Image, Input, Job, Pass, SamplerSettings, Size, Target } from '../format/run.ts';
import { glslLines, type GlslLine } from './comments.ts';
import { contentsOf, pictureSize, type Contents, type Picture } from './contents.ts';
import { IMAGE_PIXELS, parseInputOptions, parseTargetOptions, type InputOptions, type Parsed } from './directives.ts';
import { resolveRef } from './names.ts';
import type { Sandbox } from './sandbox.ts';
import { messageOf } from './text.ts';

/** The limits of the app (ProjectLimits.DEFAULT), and what a whole shader may hold. */
const LIMITS = {
	includeDepth: 16,
	sourceBytes: 1024 * 1024,
	includeExpansions: 20000,
	filesRead: 64,
	passes: 16,
	shaderBytes: 4 * 1024 * 1024,
};

const ENGINE_SAMPLERS: ReadonlySet<string> = new Set(['backbuffer', 'cameraBack', 'cameraFront']);

/** The uniforms the app gives a shader. */
export const BUILTIN_NAMES: ReadonlySet<string> = new Set([
	'time', 'runtime', 'second', 'subsecond', 'frame', 'timeDelta', 'frameRate', 'ftime', 'resolution',
	'touch', 'touchStart', 'mouse', 'pointerCount', 'pointers', 'offset', 'startRandom',
	'gravity', 'linear', 'gyroscope', 'magnetic', 'light', 'pressure', 'proximity',
	'rotationVector', 'rotationMatrix', 'orientation', 'inclinationMatrix', 'inclination',
	'nightMode', 'notificationCount', 'lastNotificationTime', 'battery', 'powerConnected', 'date', 'daytime',
	'mediaVolume', 'micAmplitude', 'cameraOrientation', 'cameraAddent', ...ENGINE_SAMPLERS,
]);

const OTHER_LANGUAGES = /\.(wgsl|agsl|sksl|hlsl|slang)$/i;
const NOT_SHADERS = /\.(json|md|markdown)$/i;

const IS_INCLUDE = /^\s*#\s*include\b/;
const IS_PRAGMA = /^\s*#\s*pragma\b/;
const IS_VERSION = /^\s*#\s*version\b/;

/** A line of a file; `file` is null for what no file asked for, such as the shader itself. */
interface Place {
	file: string | null;
	line: number;
}

export interface LoadError extends Place {
	message: string;
}

export interface SourceFile {
	file: string;
	text: string;
}

/** For every pass, by its id, where each line of its source comes from: "Ink/main.frag:3". */
export type LineMaps = Map<string, string[]>;

/** A shader that is valid as far as files go. */
export interface LoadedShader {
	errors: null;
	/** Everything it reads, transitively: includes, passes, pictures. */
	files: string[];
	/** The GLSL files among them, for what the code uses. */
	code: SourceFile[];
	job: Job;
	lineMaps: LineMaps;
	/** How many passes are drawn in each frame. */
	framePasses: number;
}

/** Load the shader whose running file is `entry`: "Ink/main.frag". */
export function loadShader(sandbox: Sandbox, entry: string): LoadedShader | { errors: LoadError[] } {
	const loader = new Loader(sandbox);
	let plan: Plan;
	try {
		plan = loader.plan(entry);
	} catch (thrown) {
		if (!(thrown instanceof LimitReached)) throw thrown;
		loader.report({ file: entry, line: 1 }, thrown.message);
		return { errors: loader.errors };
	}
	if (loader.errors.length) return { errors: loader.errors };
	const passes = plan.reached.map(pass => passOf(pass, plan.drawn.has(pass)));
	return {
		errors: null,
		files: loader.filesRead(),
		code: [...loader.glsl].map(([file, text]) => ({ file, text })),
		job: { passes, order: plan.order.map(pass => pass.rel), entry, images: Object.fromEntries(loader.images) },
		lineMaps: new Map(plan.reached.map(pass => [pass.rel, pass.lines.map(describeLine)])),
		framePasses: plan.drawn.size,
	};
}

/** A line of a pass after the includes; `file` is null for a line the app adds. */
interface PassLine extends Place {
	text: string;
}

const describeLine = ({ file, line }: PassLine): string => file === null ? 'generated' : `${file}:${line}`;

/** An input directive that waits for its uniform, which stands on the next line. */
interface PendingInput extends Parsed<InputOptions> {
	place: Place;
	path: string | null;
}

/** A pass while it is read. */
interface PassFile {
	rel: string;
	name: string;
	lines: PassLine[];
	source: string;
	es3: boolean;
	ftimeMax: number;
	history: boolean;
	target: Target;
	initial: { rel: string; place: Place } | null;
	inputs: Input[];
	/** The inputs among them that are passes. */
	reads: { pass: PassFile; previous: boolean }[];
	pendingInput: PendingInput | null;
	includes: number;
	bytes: number;
}

function newPass(rel: string): PassFile {
	const base = path.posix.basename(rel);
	return {
		rel,
		name: base === 'main.frag' ? `${path.posix.dirname(rel)}/main.frag` : base,
		lines: [],
		source: '',
		es3: false,
		ftimeMax: 3,
		history: false,
		target: {},
		initial: null,
		inputs: [],
		reads: [],
		pendingInput: null,
		includes: 0,
		bytes: 0,
	};
}

/** The order of the fields is the order in the files of runs/. */
function passOf(pass: PassFile, frameLoop: boolean): Pass {
	const { rel, name, source, es3, history, ftimeMax, target, initial, inputs } = pass;
	return { id: rel, name, source, es3, history, frameLoop, ftimeMax, target, initial: initial && initial.rel, inputs };
}

interface Plan {
	/** Every pass that is reached from the entry. */
	reached: PassFile[];
	/** Those that are drawn in each frame; the others only give a pass its initial content. */
	drawn: Set<PassFile>;
	/** What a frame draws: a pass after the ones whose current frame it reads. */
	order: PassFile[];
}

/** The rest is not read. */
class LimitReached extends Error { }

class Loader {
	readonly errors: LoadError[] = [];
	readonly images = new Map<string, Image>();
	/** The text of every GLSL file, by its path. */
	readonly glsl = new Map<string, string>();
	private readonly sandbox: Sandbox;
	private readonly passes = new Map<string, PassFile>();
	/** What each file holds; null for one that cannot be read. */
	private readonly files = new Map<string, Contents | null>();
	private readonly imageSizes = new Map<string, Size | null>();
	private bytes = 0;

	constructor(sandbox: Sandbox) {
		this.sandbox = sandbox;
	}

	report({ file, line }: Place, message: string): void {
		this.errors.push({ file, line, message });
	}

	filesRead(): string[] {
		const read: string[] = [];
		for (const [rel, contents] of this.files) if (contents) read.push(rel);
		return read.sort();
	}

	/** Everything that is reached from the entry, and the order of a frame. */
	plan(entryRel: string): Plan {
		const entry = this.loadPass(entryRel, { file: null, line: 0 }, true);
		const reached = new Set<PassFile>();
		const reach = (pass: PassFile): void => {
			if (reached.has(pass)) return;
			reached.add(pass);
			for (const read of pass.reads) reach(read.pass);
			const initial = this.loadInitial(pass);
			if (initial) reach(initial);
		};
		reach(entry);
		return { reached: [...reached], drawn: drawnWith(entry), order: this.frameOrder(entry) };
	}

	/** The pass that gives `pass` its initial content, if one does; a picture that does is added to the images. */
	private loadInitial(pass: PassFile): PassFile | null {
		if (!pass.initial) return null;
		const { rel, place } = pass.initial;
		const contents = this.contents(rel, place);
		if (!contents) return null;
		if (contents.kind === 'text') return this.loadPass(rel, place, false);
		if (contents.kind === 'picture') this.addImage(rel, contents, place);
		else this.report(place, `${path.posix.basename(rel)} is neither a picture (PNG, JPEG) nor text`);
		return null;
	}

	/** Depth first, so that a pass comes after those whose current frame it reads. */
	private frameOrder(entry: PassFile): PassFile[] {
		const order: PassFile[] = [];
		const visit = (pass: PassFile, trail: PassFile[]): void => {
			if (order.includes(pass)) return;
			const at = trail.indexOf(pass);
			if (at >= 0) {
				const cycle = [...trail.slice(at), pass].map(step => path.posix.basename(step.rel));
				this.report({ file: pass.rel, line: 1 }, `inputs form a cycle: ${cycle.join(' -> ')} (read one with frame=previous)`);
				return;
			}
			const current = pass.reads.filter(read => !read.previous && read.pass !== pass).map(read => read.pass);
			for (const read of current.sort(byPath)) visit(read, [...trail, pass]);
			order.push(pass);
		};
		visit(entry, []);
		return order;
	}

	/** The file `rel`, read once; null, with an error where it is first asked for, when it cannot be read. */
	private contents(rel: string, place: Place): Contents | null {
		const known = this.files.get(rel);
		if (known !== undefined) return known;
		let contents: Contents | null = null;
		try {
			contents = this.read(rel, place);
		} catch (thrown) {
			if (thrown instanceof LimitReached) throw thrown;
			this.report(place, messageOf(thrown));
		}
		this.files.set(rel, contents);
		return contents;
	}

	private read(rel: string, place: Place): Contents | null {
		if (this.sandbox.kind(rel) !== 'file') {
			this.report(place, `cannot find ${rel}`);
			return null;
		}
		if (this.files.size >= LIMITS.filesRead) throw new LimitReached(`the shader reads more than ${LIMITS.filesRead} files`);
		this.bytes += this.sandbox.size(rel);
		if (this.bytes > LIMITS.shaderBytes) throw new LimitReached(`the files of the shader together are larger than ${LIMITS.shaderBytes >> 20} MiB`);
		return contentsOf(this.sandbox.bytes(rel));
	}

	private resolve(ref: string, from: string, place: Place): string | null {
		const resolved = resolveRef(ref, from);
		if ('rel' in resolved) return resolved.rel;
		this.report(place, resolved.error);
		return null;
	}

	private isNamedAsShader(rel: string, place: Place): boolean {
		if (OTHER_LANGUAGES.test(rel)) {
			this.report(place, `${rel} is named as a shader in another language than GLSL, which ShaderEditor does not run; rename it if it is GLSL`);
			return false;
		}
		if (NOT_SHADERS.test(rel)) {
			const language = /json/i.test(rel) ? 'JSON' : 'Markdown';
			this.report(place, `${rel} is named as ${language}, which is not a shader; rename it if it is GLSL`);
			return false;
		}
		return true;
	}

	private loadPass(rel: string, place: Place, isEntry: boolean): PassFile {
		const known = this.passes.get(rel);
		if (known) return known;
		if (this.passes.size >= LIMITS.passes) throw new LimitReached(`the shader has more than ${LIMITS.passes} passes`);
		const pass = newPass(rel);
		this.passes.set(rel, pass);
		const contents = this.contents(rel, place);
		if (!contents) return pass;
		if (contents.kind !== 'text') {
			this.report(place, `${rel} is neither a picture (PNG, JPEG) nor text`);
			return pass;
		}
		if (!this.isNamedAsShader(rel, place)) return pass;
		this.expand(pass, rel, contents.text, [rel]);
		if (!pass.lines.some(line => /\bmain\b/.test(line.text))) {
			const asker = { file: place.file ?? rel, line: place.line || 1 };
			this.report(asker, `${rel} defines no main, so it cannot be ${isEntry ? 'run' : 'an input; include it instead'}`);
		}
		finishSource(pass);
		if (pass.pendingInput) this.report(pass.pendingInput.place, 'an input directive is not followed by a uniform sampler declaration');
		return pass;
	}

	/** Add the lines of a file to a pass, with its includes in their place. `stack` leads from the pass to the file. */
	private expand(pass: PassFile, rel: string, text: string, stack: string[]): void {
		this.glsl.set(rel, text);
		const isIncluded = stack.length > 1;
		const lines = glslLines(text);
		let conditions = 0;
		for (const [index, line] of lines.entries()) {
			const place = { file: rel, line: index + 1 };
			if (!line.continued) {
				if (/^\s*#\s*(if|ifdef|ifndef)\b/.test(line.code)) conditions++;
				else if (/^\s*#\s*endif\b/.test(line.code)) conditions--;
				else if (isIncluded && IS_VERSION.test(line.code)) this.report(place, 'an included file cannot have #version');
				else if (IS_INCLUDE.test(line.code)) {
					pass.lines.push({ ...place, text: '' });
					this.include(pass, line, rel, place, stack);
					continue;
				} else if (IS_PRAGMA.test(line.code) && this.hostDirective(pass, line, place, isIncluded, conditions > 0)) {
					pass.lines.push({ ...place, text: '' });
					continue;
				}
			}
			if (pass.pendingInput && line.code.trim()) this.bindPendingInput(pass, pass.pendingInput, line.code, isIncluded);
			pass.bytes += Buffer.byteLength(line.raw) + 1;
			if (pass.bytes > LIMITS.sourceBytes) throw new LimitReached(`${pass.name} is larger than ${LIMITS.sourceBytes >> 10} KiB once the includes are expanded`);
			pass.lines.push({ ...place, text: line.raw });
		}
		if (conditions !== 0 && isIncluded) this.report({ file: rel, line: lines.length }, 'conditional blocks are unbalanced in an included file');
	}

	private include(pass: PassFile, line: GlslLine, rel: string, place: Place, stack: string[]): void {
		pass.includes++;
		if (pass.includes > LIMITS.includeExpansions) throw new LimitReached(`${pass.name} has more than ${LIMITS.includeExpansions} #include lines once the includes are expanded`);
		if (hasBlockComment(line)) this.report(place, 'a block comment on an #include line is not allowed');
		const ref = /^\s*#\s*include\s+"([^"]*)"\s*$/.exec(line.code)?.[1];
		if (ref === undefined) {
			const isAngled = /<.*>/.test(line.code);
			this.report(place, isAngled ? 'angle-bracket includes are not supported; write #include "relative/path"' : 'malformed #include');
			return;
		}
		const target = this.resolve(ref, rel, place);
		if (!target) return;
		if (stack.length > LIMITS.includeDepth) {
			this.report(place, `includes nest deeper than ${LIMITS.includeDepth}`);
			return;
		}
		if (stack.includes(target)) {
			const cycle = [...stack, target].map(step => path.posix.basename(step));
			this.report(place, `include cycle: ${cycle.join(' -> ')}`);
			return;
		}
		const contents = this.contents(target, place);
		if (!contents) return;
		if (contents.kind !== 'text') {
			this.report(place, `${target} is not text, it cannot be included`);
			return;
		}
		if (this.isNamedAsShader(target, place)) this.expand(pass, target, contents.text, [...stack, target]);
	}

	/** Follow a pragma that is a host directive, or say why it cannot stand there. False when it is none of ours. */
	private hostDirective(pass: PassFile, line: GlslLine, place: Place, isIncluded: boolean, isConditional: boolean): boolean {
		const alias = /^\s*#\s*pragma\s+(se[._:]\w+|se_\w+)/.exec(line.code)?.[1];
		if (alias) this.report(place, `${alias} is not a host directive; write #pragma se ${/\w+$/.exec(alias)?.[0]}`);
		const directive = /^\s*#\s*pragma\s+se\b(.*)$/.exec(line.code)?.[1];
		if (directive === undefined) return false;
		if (isIncluded) this.report(place, 'host directives are not allowed in an included file');
		else if (isConditional) this.report(place, 'host directives are not allowed inside #if blocks');
		else if (hasBlockComment(line)) this.report(place, 'a block comment on a host directive line is not allowed');
		else if (/\\\s*$/.test(line.raw)) this.report(place, 'a host directive cannot continue on the next line');
		else this.runDirective(pass, directive, place);
		return true;
	}

	private runDirective(pass: PassFile, directive: string, place: Place): void {
		const [, command, rest = ''] = /^\s+(\w+)(.*)$/.exec(directive) ?? [];
		const [, quoted = null, afterPath = rest] = /^\s*"([^"]*)"(.*)$/.exec(rest) ?? [];
		if (command === 'input') this.inputDirective(pass, quoted, afterPath, place);
		else if (command === 'target') this.targetDirective(pass, quoted, afterPath, place);
		else this.report(place, `unknown host command "${command ?? directive.trim()}": se input or se target`);
	}

	private inputDirective(pass: PassFile, quoted: string | null, text: string, place: Place): void {
		const parsed = parseInputOptions(text, problem => this.report(place, problem));
		if (quoted === null && !parsed.given.size) this.report(place, 'se input needs a path or options');
		else pass.pendingInput = { ...parsed, place, path: quoted };
	}

	private targetDirective(pass: PassFile, quoted: string | null, text: string, place: Place): void {
		const { options } = parseTargetOptions(text, problem => this.report(place, problem));
		if (pass.target.seen) {
			this.report(place, 'a shader file may have at most one se target');
			return;
		}
		if (quoted !== null) {
			this.report(place, 'se target takes options, not a path');
			return;
		}
		// The order of the fields is the order in the files of runs/.
		const { scale, size, format = 'rgba8', present = 'nearest', fps } = options;
		pass.target = { seen: true, line: place.line, scale, size, format, present, fps };
		if (options.initial === undefined) return;
		const initial = this.resolve(options.initial, pass.rel, place);
		if (initial) pass.initial = { rel: initial, place };
	}

	private bindPendingInput(pass: PassFile, pending: PendingInput, code: string, isIncluded: boolean): void {
		pass.pendingInput = null;
		if (isIncluded) {
			this.report(pending.place, 'an input directive is not followed by a uniform sampler declaration in the same file');
			return;
		}
		const [, type, name] = /^\s*uniform\s+(?:(?:lowp|mediump|highp)\s+)?(sampler\w+)\s+(\w+)\s*;\s*$/.exec(code) ?? [];
		if (!type || !name) {
			this.report(pending.place, 'an input directive must be followed by one `uniform sampler2D name;` declaration on a line of its own');
			return;
		}
		const input = pending.path === null ? this.engineInput(pass, pending, name) : this.fileInput(pass, pending, pending.path, type, name);
		if (!input) return;
		if (type === 'samplerCube' && input.kind !== 'image') this.report(pending.place, 'samplerCube reads a picture');
		pass.inputs.push(input);
	}

	private engineInput(pass: PassFile, { options, given, place }: PendingInput, name: string): Input | null {
		if (!ENGINE_SAMPLERS.has(name)) {
			this.report(place, `"${name}" is not an engine sampler; give a path`);
			return null;
		}
		if (given.has('frame')) {
			this.report(place, 'frame= does not apply to an engine sampler');
			return null;
		}
		if (name === 'backbuffer') pass.history = true;
		else if (given.has('mipmap') && options.mipmap !== 'none') this.report(place, 'mipmap on a camera is an error');
		return { name, kind: 'engine', cube: false, previous: false, ...samplerSettings(options, 'nearest') };
	}

	private fileInput(pass: PassFile, pending: PendingInput, ref: string, type: string, name: string): Input | null {
		const { place } = pending;
		if (BUILTIN_NAMES.has(name)) {
			this.report(place, `an input cannot replace the builtin uniform "${name}"`);
			return null;
		}
		const target = this.resolve(ref, pass.rel, place);
		if (!target) return null;
		const contents = this.contents(target, place);
		if (!contents) return null;
		if (contents.kind === 'picture') return this.imageInput(pending, target, contents, type, name);
		if (contents.kind === 'text') return this.passInput(pass, pending, target, type, name);
		this.report(place, `${path.posix.basename(target)} is neither a picture (PNG, JPEG) nor text`);
		return null;
	}

	private imageInput({ options, given, place }: PendingInput, target: string, picture: Picture, type: string, name: string): Input | null {
		if (given.has('frame')) {
			this.report(place, 'frame= does not apply to a picture');
			return null;
		}
		const size = this.addImage(target, picture, place);
		const cube = type === 'samplerCube';
		if (cube) {
			if (given.has('wrap')) this.report(place, 'wrap does not apply to a cubemap');
			if (size && size[0] !== 6 * size[1]) this.report(place, `a cubemap strip must be six times as wide as high; ${target} is ${size[0]}x${size[1]}`);
		} else if (type !== 'sampler2D') {
			this.report(place, `${type} cannot read a picture`);
		}
		return { name, kind: 'image', ref: target, cube, previous: false, ...samplerSettings(options, 'linear') };
	}

	private passInput(pass: PassFile, { options, place }: PendingInput, target: string, type: string, name: string): Input | null {
		if (!this.isNamedAsShader(target, place)) return null;
		if (type !== 'sampler2D') {
			this.report(place, `${type} cannot read a pass; use sampler2D`);
			return null;
		}
		const previous = options.frame === 'previous';
		const read = this.loadPass(target, place, false);
		if (previous) read.history = true;
		else if (read === pass) this.report(place, 'a pass cannot read its own current frame; use frame=previous');
		pass.reads.push({ pass: read, previous });
		return { name, kind: 'pass', ref: target, cube: false, previous, ...samplerSettings(options, 'nearest') };
	}

	/** A picture of the shader, and its size, which is limited before anybody decodes it. */
	private addImage(rel: string, picture: Picture, place: Place): Size | null {
		const known = this.imageSizes.get(rel);
		if (known !== undefined) return known;
		const size = pictureSize(picture);
		if (!size) this.report(place, `${rel} is not a picture that can be read`);
		else if (size[0] * size[1] > IMAGE_PIXELS) this.report(place, `${rel} is ${size[0]}x${size[1]} pixels; at most ${IMAGE_PIXELS} pixels`);
		this.imageSizes.set(rel, size);
		this.images.set(rel, { b64: picture.bytes.toString('base64'), mime: picture.mime });
		return size;
	}
}

const byPath = (a: PassFile, b: PassFile): number => a.rel < b.rel ? -1 : Number(a.rel > b.rel);

/** `entry` and every pass it reads, directly or not, in its current or its last frame. */
function drawnWith(entry: PassFile): Set<PassFile> {
	const drawn = new Set([entry]);
	for (const pass of drawn) for (const read of pass.reads) drawn.add(read.pass);
	return drawn;
}

const hasBlockComment = (line: GlslLine): boolean => line.raw.replace(/\/\/.*$/, '').includes('/*');

function samplerSettings({ filter, min = filter, mag = filter, mipmap, wrap }: InputOptions, usual: 'nearest' | 'linear'): SamplerSettings {
	const [across, up] = wrap ?? ['clamp', 'clamp'];
	return { min: min ?? usual, mag: mag ?? usual, mip: mipmap ?? 'none', ws: across, wt: up };
}

/** The source as the app gives it to the driver: its define after the #version, no external samplers, ASCII only. */
function finishSource(pass: PassFile): void {
	const { lines } = pass;
	const version = lines.findIndex(line => IS_VERSION.test(line.text));
	pass.es3 = /300\s+es/.test(lines[version]?.text ?? '');
	lines.splice(version + 1, 0, { text: '#define SHADER_EDITOR 1', file: null, line: 0 });
	for (const line of lines) {
		line.text = line.text
			.replace(/\bsamplerExternalOES\b/g, 'sampler2D')
			.replace(/^\s*#\s*extension\s+GL_OES_EGL_image_external\w*.*$/, '')
			.replace(/[^\x09\x20-\x7e]/g, ' ');
		if (/^\s*uniform\s+(?:(?:lowp|mediump|highp)\s+)?sampler2D\s+backbuffer\s*;/.test(line.text)) pass.history = true;
	}
	pass.source = lines.map(line => line.text).join('\n');
	const period = /#define[ \t]+FTIME_PERIOD[ \t]+([0-9.]+)/.exec(pass.source)?.[1];
	if (period) pass.ftimeMax = parseFloat(period);
}
