// The options of the host directives, `#pragma se input` and `#pragma se target`: name=value, in any order.
import type { Filter, Mipmap, Size, TextureFormat, Wrap } from '../format/run.ts';

/** The most pixels a picture or a target may have (ProjectLimits). */
export const IMAGE_PIXELS = 4096 * 4096;

export interface InputOptions {
	frame?: 'current' | 'previous';
	filter?: Filter;
	min?: Filter;
	mag?: Filter;
	mipmap?: Mipmap;
	/** From left to right, and from bottom to top. */
	wrap?: [Wrap, Wrap];
}

export interface TargetOptions {
	scale?: number;
	size?: Size;
	format?: TextureFormat;
	/** The path of an image or a shader. */
	initial?: string;
	present?: Filter;
	fps?: number;
}

/** Puts the value of one option where it belongs, or says why it cannot be that. */
type Rule<Options> = (options: Options, value: string) => string | null;
type Rules<Options> = Map<string, Rule<Options>>;

const FILTERS: Filter[] = ['nearest', 'linear'];
const WRAPS: Wrap[] = ['clamp', 'repeat', 'mirror'];

/** The option `name`, which is one of a few words. */
function choice<Options, Name extends keyof Options & string>(name: Name, allowed: (Options[Name] & string)[]): [string, Rule<Options>] {
	return [name, (options, value) => {
		const chosen = allowed.find(word => word === value);
		if (chosen === undefined) return `${name}=${value}: expected ${allowed.join('|')}`;
		options[name] = chosen;
		return null;
	}];
}

const INPUT_RULES: Rules<InputOptions> = new Map([
	choice<InputOptions, 'frame'>('frame', ['current', 'previous']),
	choice<InputOptions, 'filter'>('filter', FILTERS),
	choice<InputOptions, 'min'>('min', FILTERS),
	choice<InputOptions, 'mag'>('mag', FILTERS),
	choice<InputOptions, 'mipmap'>('mipmap', ['none', ...FILTERS]),
	['wrap', setWrap],
]);

const TARGET_RULES: Rules<TargetOptions> = new Map([
	['scale', setScale],
	['size', setSize],
	choice<TargetOptions, 'format'>('format', ['rgba8', 'rgba16f']),
	['initial', setInitial],
	choice<TargetOptions, 'present'>('present', FILTERS),
	['fps', setFps],
]);

function setWrap(options: InputOptions, value: string): string | null {
	const [across, up = across, ...more] = value.split(',').map(word => WRAPS.find(wrap => wrap === word) ?? null);
	if (!across || !up || more.length) return `wrap=${value}: expected clamp|repeat|mirror, one or two`;
	options.wrap = [across, up];
	return null;
}

function setScale(options: TargetOptions, value: string): string | null {
	const scale = Number(value);
	const isDecimal = /^\d*\.?\d{1,6}$|^\d+$/.test(value);
	if (!isDecimal || !(scale > 0 && scale <= 1)) return `scale=${value}: a decimal above 0 and at most 1`;
	options.scale = scale;
	return null;
}

function setSize(options: TargetOptions, value: string): string | null {
	const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(value);
	if (!match) return `size=${value}: expected WIDTHxHEIGHT`;
	const size: Size = [Number(match[1]), Number(match[2])];
	if (size[0] * size[1] > IMAGE_PIXELS) return `size=${value}: more than ${IMAGE_PIXELS} pixels`;
	options.size = size;
	return null;
}

function setInitial(options: TargetOptions, value: string): string | null {
	const path = /^"([^"]+)"$/.exec(value)?.[1];
	if (path === undefined) return 'initial= takes a quoted path';
	options.initial = path;
	return null;
}

function setFps(options: TargetOptions, value: string): string | null {
	const fps = Number(value);
	if (!(fps > 0)) return `fps=${value}: expected a number above 0`;
	options.fps = fps;
	return null;
}

/** What a directive says: its options, and the names of all that are given, also of those with a value that cannot be. */
export interface Parsed<Options> {
	options: Options;
	given: Set<string>;
}

type Report = (problem: string) => void;

export function parseInputOptions(text: string, report: Report): Parsed<InputOptions> {
	const parsed = parse('input', INPUT_RULES, {}, text, report);
	if (parsed.given.has('filter') && (parsed.given.has('min') || parsed.given.has('mag'))) report('filter cannot be combined with min or mag');
	return parsed;
}

export function parseTargetOptions(text: string, report: Report): Parsed<TargetOptions> {
	const parsed = parse('target', TARGET_RULES, {}, text, report);
	if (parsed.given.has('scale') && parsed.given.has('size')) report('scale and size exclude each other');
	if (!parsed.given.size) report('se target needs at least one option');
	return parsed;
}

function parse<Options>(command: string, rules: Rules<Options>, options: Options, text: string, report: Report): Parsed<Options> {
	const given = new Set<string>();
	const option = /\s*([A-Za-z]\w*)=("[^"]*"|\S+)/y;
	let end = 0;
	for (let match = option.exec(text); match; match = option.exec(text)) {
		end = option.lastIndex;
		const [, name = '', value = ''] = match;
		const set = rules.get(name);
		if (!set) {
			report(`unknown option "${name}" of se ${command}`);
		} else if (given.has(name)) {
			report(`option "${name}" is given twice`);
		} else {
			given.add(name);
			const problem = set(options, value);
			if (problem) report(problem);
		}
	}
	const rest = text.slice(end).trim();
	if (rest) report(`unexpected text after the options: ${rest}`);
	return { options, given };
}
