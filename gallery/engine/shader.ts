// A shader that is open on a canvas. It owns the WebGL 2 context and everything in it, and draws the frames:
// which passes, in which order, and what they hold before the first one.
import type { CompileError, Job, Size } from '../../format/run.ts';
import { CannotOpen, type GivenFrame, type Moment, type OpenShader } from './engine.ts';
import { Painter } from './painter.ts';
import { OpenPass } from './pass.ts';
import { compilePass, DriverRefusal, prepareTriangle, type Program } from './program.ts';
import { Samplers } from './samplers.ts';
import { Targets } from './targets.ts';
import { Textures } from './textures.ts';

/** When a pass is drawn that gives another one its initial content: the beginning, at noon, with no finger. */
const BEFORE_THE_FIRST_FRAME: Moment = {
	time: 0,
	fingers: [],
	lastFinger: null,
	clock: { year: 2026, month: 5, day: 21, seconds: 43200 },
};

/** Open a shader on a canvas with WebGL 2. Throws CannotOpen. */
export async function open(canvas: HTMLCanvasElement, job: Job, size: Size, rate: number): Promise<GlShader> {
	const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
	if (!gl) throw new CannotOpen('none');
	try {
		return await openIn(gl, job, size, rate);
	} catch (thrown) {
		const isLost = gl.isContextLost();
		letGo(gl);
		throw isLost ? new CannotOpen('lost') : thrown;
	}
}

async function openIn(gl: WebGL2RenderingContext, job: Job, size: Size, rate: number): Promise<GlShader> {
	for (const extension of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear']) gl.getExtension(extension);
	prepareTriangle(gl);
	const programs = compilePasses(gl, job);
	try {
		const textures = new Textures(gl);
		const shader = new GlShader(gl, job, programs, textures, size, rate);
		await textures.loadPictures(job);
		shader.restart();
		return shader;
	} catch (thrown) {
		// A target this GPU has not, or a picture that cannot be read: it is told like an error in the first line.
		throw new CannotOpen('compile', [{ pass: job.entry, log: `ERROR: 0:1: ${thrown instanceof Error ? thrown.message : String(thrown)}` }]);
	}
}

/** The programs of all passes. Throws CannotOpen with what is wrong in each of them. */
function compilePasses(gl: WebGL2RenderingContext, { passes }: Job): Map<string, Program> {
	const programs = new Map<string, Program>();
	const errors: CompileError[] = [];
	for (const pass of passes) {
		try {
			programs.set(pass.id, compilePass(gl, pass));
		} catch (refusal) {
			if (!(refusal instanceof DriverRefusal)) throw refusal;
			errors.push({ pass: pass.id, log: refusal.message });
		}
	}
	if (errors.length) throw new CannotOpen('compile', errors);
	return programs;
}

/** Free a context now: a browser keeps only so many, and waits for its garbage collector otherwise. */
function letGo(gl: WebGL2RenderingContext): void {
	if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
}

export class GlShader implements OpenShader {
	private readonly gl: WebGL2RenderingContext;
	private readonly job: Job;
	private readonly rate: number;
	private readonly textures: Textures;
	private readonly samplers: Samplers;
	private readonly targets: Targets;
	private readonly passes = new Map<string, OpenPass>();
	private readonly painter: Painter;
	/** The running shader: the pass that is shown. */
	private readonly entry: OpenPass;
	readonly uses: ReadonlySet<string>;
	private surface: Size;
	private wasTouched = false;

	constructor(gl: WebGL2RenderingContext, job: Job, programs: ReadonlyMap<string, Program>, textures: Textures, surface: Size, rate: number) {
		this.gl = gl;
		this.job = job;
		this.rate = rate;
		this.textures = textures;
		this.surface = surface;
		this.samplers = new Samplers(gl);
		this.targets = new Targets(gl, this.samplers);
		const readWithMipmaps = new Set(job.passes.flatMap(({ inputs }) => inputs).flatMap(input => input.kind === 'pass' && input.mip !== 'none' ? [input.ref] : []));
		for (const pass of job.passes) {
			const program = programs.get(pass.id);
			if (!program) throw new Error(`${pass.id} was not compiled`);
			this.passes.set(pass.id, new OpenPass(gl, this.targets, pass, program, { surface, hasMipmaps: readWithMipmaps.has(pass.id), rate }));
		}
		this.uses = new Set([...programs.values()].flatMap(({ uniforms }) => uniforms.map(({ name }) => name)));
		this.entry = this.passOf(job.entry);
		this.painter = new Painter(gl, this.passes, this.targets, textures, this.samplers);
	}

	private passOf(id: string): OpenPass {
		const pass = this.passes.get(id);
		if (!pass) throw new Error(`${id} is no pass`);
		return pass;
	}

	restart(): void {
		for (const pass of this.passes.values()) pass.restart();
		const filled = new Set<OpenPass>();
		for (const pass of this.passes.values()) this.fillInitial(pass, filled);
	}

	/** Give a pass its initial content, after the passes it depends on. */
	private fillInitial(pass: OpenPass, filled: Set<OpenPass>): void {
		if (filled.has(pass)) return;
		filled.add(pass);
		const { inputs, initial } = pass.pass;
		for (const input of inputs) if (input.kind === 'pass') this.fillInitial(this.passOf(input.ref), filled);
		if (initial === null) return;
		const source = this.passes.get(initial);
		if (!source) {
			pass.fill(this.textures.picture({ ref: initial, cube: false }));
			return;
		}
		this.fillInitial(source, filled);
		const picture = this.targets.create(source.size, source.format, false);
		const reading = { moment: BEFORE_THE_FIRST_FRAME, fingerCameDown: false, frame: 0, timeDelta: 1 / this.rate, rate: this.rate, surface: this.surface };
		this.painter.draw({ pass: source, into: picture, reading, isInitial: true });
		pass.fill(picture);
		this.gl.deleteTexture(picture);
	}

	resize(size: Size): void {
		if (size[0] === this.surface[0] && size[1] === this.surface[1]) return;
		this.surface = size;
		for (const pass of this.passes.values()) pass.resize(size);
	}

	draw(moment: Moment): GivenFrame {
		this.drawPasses(moment);
		this.show();
		return new FencedFrame(this.gl);
	}

	/**
	 * Draw the frame of a moment, unseen. The `fps` of the running shader is the whole picture's: nothing is drawn
	 * in between. Any other pass with an `fps` is held back by itself, and its own draws are its frames.
	 */
	drawPasses(moment: Moment): void {
		if (!this.entry.isDue(moment.time)) return;
		if (moment.camera) this.textures.showCamera(moment.camera);
		const isTouched = moment.fingers.length > 0;
		for (const id of this.job.order) {
			const pass = this.passOf(id);
			if (pass !== this.entry && !pass.isDue(moment.time)) continue;
			const { into, ...timing } = pass.begin(moment.time);
			const reading = { moment, fingerCameDown: isTouched && !this.wasTouched, ...timing, rate: this.rate, surface: this.surface };
			this.painter.draw({ pass, into, reading });
			pass.end();
		}
		for (const pass of this.passes.values()) pass.completeFrame();
		this.wasTouched = isTouched;
	}

	private show(): void {
		const { canvas } = this.gl;
		const [width, height] = this.surface;
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		this.targets.show(this.entry.previous, this.entry.pass.target.present ?? 'nearest', this.surface);
	}

	/** The last frame as RGBA, 8 bits each, the bottom row first. The GPU is through with it then. */
	read(): Uint8Array {
		const { gl, surface } = this;
		const [width, height] = surface;
		const picture = this.targets.create(surface, 'rgba8', false);
		this.targets.copyOpaque(this.entry.previous, this.entry.pass.target.present ?? 'nearest', picture, surface);
		const pixels = new Uint8Array(width * height * 4);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		gl.deleteTexture(picture);
		return pixels;
	}

	/** Wait until the GPU is through with everything it was given. */
	finish(): void {
		this.gl.finish();
	}

	close(): void {
		letGo(this.gl);
	}
}

class FencedFrame implements GivenFrame {
	private readonly gl: WebGL2RenderingContext;
	private fence: WebGLSync | null;

	constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
		gl.flush();
	}

	isDone(): boolean {
		if (!this.fence) return true;
		if (this.gl.getSyncParameter(this.fence, this.gl.SYNC_STATUS) !== this.gl.SIGNALED) return false;
		this.gl.deleteSync(this.fence);
		this.fence = null;
		return true;
	}
}
