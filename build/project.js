'use strict';
// What a shader is, and which files belong to it: the project format of the app
// (docs/project-mode/SPEC.md) read from an author's folder. A port of the loader of the private
// `render` tool, which draws shaders of this format; rules and wording follow the app. Reads go
// through a Sandbox, limits are the app's (ProjectLimits) plus a size for the whole shader.
//
// loadShader(sandbox, 'Ink/main.frag') -> {
//   errors: [{ file, line, message }],   // empty when the shader is valid as far as files go
//   files: ['Ink/main.frag', ...],       // everything it reads, transitively: includes, passes, pictures
//   job: {...},                          // what the page needs to draw it
//   passes: 2,                           // passes that are drawn each frame
//   code: [{ file, text }],              // the GLSL files read, for what the code uses
// }
const path = require('path');

/** The limits of the app (ProjectLimits.DEFAULT), and what a whole shader may hold. */
const LIMITS = { includeDepth: 16, sourceBytes: 1024 * 1024, includeExpansions: 20000, filesRead: 64, passes: 16, imagePixels: 4096 * 4096, shaderBytes: 4 * 1024 * 1024 };

const BUILTIN_SAMPLERS = { backbuffer: 'sampler2D', cameraBack: 'samplerExternalOES', cameraFront: 'samplerExternalOES' };
const BUILTIN_NAMES = new Set(('time runtime second subsecond frame timeDelta frameRate ftime resolution touch touchStart mouse ' +
	'pointerCount pointers offset startRandom gravity linear gyroscope magnetic light pressure proximity rotationVector ' +
	'rotationMatrix orientation inclinationMatrix inclination nightMode notificationCount lastNotificationTime battery ' +
	'powerConnected date daytime mediaVolume micAmplitude cameraOrientation cameraAddent backbuffer cameraBack cameraFront').split(' '));
const OTHER_LANGUAGES = /\.(wgsl|agsl|sksl|hlsl|slang)$/i, NOT_SHADERS = /\.(json|md|markdown)$/i;

// ---------------------------------------------------------------- names (ProjectPath, Naming)
const INVALID = '\\":*?<>|';   // and "/" between segments: a character no folder holds in a name

/** Why `ref`, as a shader writes it, is no path the app takes; null when it is one. */
function pathProblem(ref) {
	if (!ref) return 'the path is empty';
	if (/[\u0000-\u001f\u007f-\u009f]/.test(ref)) return 'the path has a control character';
	if (ref.includes('"')) return 'the path has a double quote';
	if (ref.includes('\\')) return 'the path has a backslash, use / instead';
	if (ref.startsWith('/')) return 'the path is absolute';
	if (/^[A-Za-z]:/.test(ref) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(ref)) return 'the path is a drive or an address, not a path in the folder';
	return null;
}

/** Why one name of a path cannot be a name in the app's library; null when it can (Naming.check, the zip's rule). */
function nameProblem(name) {
	if (!name.trim()) return 'a name is empty';
	for (const c of name) if (INVALID.includes(c) || /[\u0000-\u001f\u007f-\u009f]/.test(c)) return `"${name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')}" has a character that no folder holds in a name`;
	if (/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/.test(name)) return `"${name}" has a character that changes the direction of text or shows nothing`;
	if (name.startsWith('.')) return `"${name}" starts with a dot; the app does not share such a file, so it would be missing`;
	if (Buffer.byteLength(name) > 255) return `"${name.slice(0, 30)}…" is longer than a name may be`;
	return null;
}

/**
 * Resolve `ref` against the folder of `fromRel` (null for the root). Returns the path relative to
 * the root, in NFC, or { error }.
 */
function resolveRef(ref, fromRel) {
	const bad = pathProblem(ref);
	if (bad) return { error: `"${ref.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?').slice(0, 80)}": ${bad}` };
	const parts = fromRel ? fromRel.split('/').slice(0, -1) : [];
	for (const seg of ref.normalize('NFC').split('/')) {
		if (seg === '' || seg === '.') continue;
		if (seg === '..') {
			if (!parts.length) return { error: `"${ref}" leaves the folder` };
			parts.pop();
			continue;
		}
		parts.push(seg);
	}
	if (!parts.length) return { error: `"${ref}" names the folder, not a file` };
	if (parts.some(p => /^\.(git|hg|svn)$/i.test(p))) return { error: `"${ref}" is inside a version-control folder` };
	for (const p of parts) { const b = nameProblem(p); if (b) return { error: b }; }
	return { rel: parts.join('/') };
}

// ---------------------------------------------------------------- files
// The size of a picture without decoding it: PNG's header, or JPEG's first frame marker.
function pictureSize(b, kind) {
	if (kind === 'png') return b.length >= 24 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
	for (let i = 2; i + 9 < b.length;) {
		if (b[i] !== 0xff) { i++; continue; }
		const m = b[i + 1];
		if (m === 0xff) { i++; continue; }
		if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
		if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
		i += 2 + b.readUInt16BE(i + 2);
	}
	return null;
}

function classify(b) {
	if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { kind: 'png', b };
	if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'jpeg', b };
	try { return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') }; }
	catch (e) { return { kind: 'other', b }; }
}

// Blank the comments of a text, line by line, so that directives are looked for in code only.
function lex(text) {
	const raw = text.split('\n'), code = [], cont = [];
	let block = false, prevCont = false;
	for (const line of raw) {
		let out = '', i = 0;
		cont.push(prevCont);
		while (i < line.length) {
			if (block) { const e = line.indexOf('*/', i); if (e < 0) { out += ' '.repeat(line.length - i); i = line.length; } else { out += ' '.repeat(e + 2 - i); i = e + 2; block = false; } }
			else if (line.startsWith('//', i)) { out += ' '.repeat(line.length - i); i = line.length; }
			else if (line.startsWith('/*', i)) { block = true; out += '  '; i += 2; }
			else out += line[i++];
		}
		code.push(out);
		prevCont = /\\\s*$/.test(line) && !/^\s*\/\//.test(line) ? true : /\\$/.test(line);
	}
	return { raw, code, cont };
}

const KEYS = {
	input: { frame: ['current', 'previous'], filter: ['nearest', 'linear'], min: ['nearest', 'linear'], mag: ['nearest', 'linear'],
		mipmap: ['none', 'nearest', 'linear'], wrap: null },
	target: { scale: null, size: null, format: ['rgba8', 'rgba16f'], initial: null, present: ['nearest', 'linear'], fps: null },
};

class Stop extends Error { }   // a limit was hit: the rest is not read

class Loader {
	constructor(sandbox) {
		this.sb = sandbox;
		this.errors = []; this.passes = new Map(); this.images = new Map(); this.sources = new Map();
		this.glsl = new Map(); this.total = 0;
	}
	err(f, n, m) { this.errors.push({ file: f, line: n, message: m }); }

	// The file `rel` as bytes classified, once; null with an error when it cannot be read.
	getFile(rel, f, n) {
		if (this.sources.has(rel)) return this.sources.get(rel);
		let r = null;
		try {
			const kind = this.sb.kind(rel);
			if (kind !== 'file') this.err(f, n, `cannot find ${rel}`);
			else {
				const size = this.sb.size(rel);
				if (this.sources.size >= LIMITS.filesRead) throw new Stop(`the shader reads more than ${LIMITS.filesRead} files`);
				if ((this.total += size) > LIMITS.shaderBytes) throw new Stop(`the files of the shader together are larger than ${LIMITS.shaderBytes >> 20} MiB`);
				r = classify(this.sb.bytes(rel));
			}
		} catch (e) {
			if (e instanceof Stop) throw e;
			this.err(f, n, e.message);
		}
		this.sources.set(rel, r);
		return r;
	}

	resolve(ref, from, f, n) {
		const r = resolveRef(ref, from);
		if (r.error) { this.err(f, n, r.error); return null; }
		return r.rel;
	}

	checkName(rel, f, n) {
		if (OTHER_LANGUAGES.test(rel)) { this.err(f, n, `${rel} is named as a shader in another language than GLSL, which ShaderEditor does not run; rename it if it is GLSL`); return false; }
		if (NOT_SHADERS.test(rel)) { this.err(f, n, `${rel} is named as ${/json/i.test(rel) ? 'JSON' : 'Markdown'}, which is not a shader; rename it if it is GLSL`); return false; }
		return true;
	}

	parseOptions(cmd, rest, f, n) {
		const o = {}, re = /\s*([A-Za-z]\w*)=("[^"]*"|\S+)/y;
		let m, last = 0;
		while ((m = re.exec(rest))) {
			last = re.lastIndex;
			const [, k, v] = m;
			if (!Object.hasOwn(KEYS[cmd], k)) this.err(f, n, `unknown option "${k}" of se ${cmd}`);
			else if (Object.hasOwn(o, k)) this.err(f, n, `option "${k}" is given twice`);
			else {
				const allowed = KEYS[cmd][k];
				if (allowed && !allowed.includes(v)) this.err(f, n, `${k}=${v}: expected ${allowed.join('|')}`);
				else if (k === 'wrap' && !/^(clamp|repeat|mirror)(,(clamp|repeat|mirror))?$/.test(v)) this.err(f, n, `wrap=${v}: expected clamp|repeat|mirror, one or two`);
				else if (k === 'scale' && !(/^\d*\.?\d{1,6}$|^\d+$/.test(v) && +v > 0 && +v <= 1)) this.err(f, n, `scale=${v}: a decimal above 0 and at most 1`);
				else if (k === 'size' && !/^[1-9]\d*x[1-9]\d*$/.test(v)) this.err(f, n, `size=${v}: expected WIDTHxHEIGHT`);
				else if (k === 'size' && v.split('x').reduce((a, b) => a * b, 1) > LIMITS.imagePixels) this.err(f, n, `size=${v}: more than ${LIMITS.imagePixels} pixels`);
				else if (k === 'fps' && !(+v > 0)) this.err(f, n, `fps=${v}: expected a number above 0`);
				else if (k === 'initial' && !/^"[^"]+"$/.test(v)) this.err(f, n, 'initial= takes a quoted path');
				o[k] = v;
			}
		}
		if (rest.slice(last).trim()) this.err(f, n, `unexpected text after the options: ${rest.slice(last).trim()}`);
		if (cmd === 'input' && o.filter && (o.min || o.mag)) this.err(f, n, 'filter cannot be combined with min or mag');
		if (cmd === 'target' && o.scale && o.size) this.err(f, n, 'scale and size exclude each other');
		if (cmd === 'target' && !Object.keys(o).length) this.err(f, n, 'se target needs at least one option');
		return o;
	}

	loadPass(rel, from, f, n) {
		if (this.passes.has(rel)) return this.passes.get(rel);
		if (this.passes.size >= LIMITS.passes) throw new Stop(`the shader has more than ${LIMITS.passes} passes`);
		const p = { rel, name: path.posix.basename(rel) === 'main.frag' ? path.posix.dirname(rel) + '/main.frag' : path.posix.basename(rel),
			lines: [], inputs: [], target: {}, history: false, deps: [], initials: [], expansions: 0, bytes: 0 };
		this.passes.set(rel, p);
		const file = this.getFile(rel, f, n);
		if (!file) return p;
		if (file.kind !== 'text') { this.err(f, n, `${rel} is neither a picture (PNG, JPEG) nor text`); return p; }
		if (!this.checkName(rel, f, n)) return p;
		p.pendingInput = null;
		this.expand(p, rel, [rel], 0);
		if (!/\bmain\b/.test(p.lines.map(l => l.t).join('\n'))) this.err(f || rel, n || 1, `${rel} defines no main, so it cannot be ${from ? 'an input; include it instead' : 'run'}`);
		// sources the app generates, then ASCII only
		const at = p.lines.findIndex(l => /^\s*#\s*version\b/.test(l.t));
		p.version300 = at >= 0 && /300\s+es/.test(p.lines[at].t);
		p.lines.splice(at + 1, 0, { t: '#define SHADER_EDITOR 1', f: null, n: 0 });
		for (const l of p.lines) {
			l.t = l.t.replace(/\bsamplerExternalOES\b/g, 'sampler2D').replace(/^\s*#\s*extension\s+GL_OES_EGL_image_external\w*.*$/, '');
			l.t = l.t.replace(/[^\x09\x20-\x7e]/g, ' ');
		}
		p.source = p.lines.map(l => l.t).join('\n');
		const ft = p.source.match(/#define[ \t]+FTIME_PERIOD[ \t]+([0-9.]+)/);
		p.ftimeMax = ft ? parseFloat(ft[1]) : 3;
		if (p.lines.some(l => /^\s*uniform\s+(?:(?:lowp|mediump|highp)\s+)?sampler2D\s+backbuffer\s*;/.test(l.t))) p.history = true;
		if (p.pendingInput) this.err(p.pendingInput.f, p.pendingInput.n, 'an input directive is not followed by a uniform sampler declaration');
		return p;
	}

	expand(p, rel, stack, depth) {
		const file = this.getFile(rel);
		this.glsl.set(rel, file.text);
		const { raw, code, cont } = lex(file.text);
		let cond = 0;
		for (let i = 0; i < raw.length; i++) {
			const n = i + 1, c = code[i];
			const line = { t: raw[i], f: rel, n };
			const isInc = !cont[i] && /^\s*#\s*include\b/.test(c), isPragma = !cont[i] && /^\s*#\s*pragma\b/.test(c);
			if (!cont[i]) {
				if (/^\s*#\s*(if|ifdef|ifndef)\b/.test(c)) cond++;
				else if (/^\s*#\s*endif\b/.test(c)) cond--;
			}
			if (!cont[i] && /^\s*#\s*version\b/.test(c) && depth > 0) this.err(rel, n, 'an included file cannot have #version');
			if (isInc) {
				if (++p.expansions > LIMITS.includeExpansions) throw new Stop(`${p.name} has more than ${LIMITS.includeExpansions} #include lines once the includes are expanded`);
				if (/\/\*/.test(raw[i].replace(/\/\/.*$/, ''))) this.err(rel, n, 'a block comment on an #include line is not allowed');
				const m = /^\s*#\s*include\s+"([^"]*)"\s*$/.exec(c);
				if (!m) { this.err(rel, n, /<.*>/.test(c) ? 'angle-bracket includes are not supported; write #include "relative/path"' : 'malformed #include'); line.t = ''; p.lines.push(line); continue; }
				const target = this.resolve(m[1], rel, rel, n);
				line.t = '';
				p.lines.push(line);
				if (!target) continue;
				if (depth + 1 > LIMITS.includeDepth) { this.err(rel, n, `includes nest deeper than ${LIMITS.includeDepth}`); continue; }
				if (stack.includes(target)) { this.err(rel, n, `include cycle: ${[...stack, target].map(x => path.posix.basename(x)).join(' -> ')}`); continue; }
				const inc = this.getFile(target, rel, n);
				if (!inc) continue;
				if (inc.kind !== 'text') { this.err(rel, n, `${target} is not text, it cannot be included`); continue; }
				if (!this.checkName(target, rel, n)) continue;
				this.expand(p, target, [...stack, target], depth + 1);
				continue;
			}
			if (isPragma) {
				const alias = /^\s*#\s*pragma\s+se[._:]\w+|^\s*#\s*pragma\s+se_\w+/.exec(c);
				if (alias) this.err(rel, n, `${alias[0].trim().split(/\s+/).pop()} is not a host directive; write #pragma se ${/\w+$/.exec(alias[0])[0]}`);
				const m = /^\s*#\s*pragma\s+se\b(.*)$/.exec(c);
				if (m) {
					line.t = '';
					p.lines.push(line);
					if (depth > 0) { this.err(rel, n, 'host directives are not allowed in an included file'); continue; }
					if (cond > 0) { this.err(rel, n, 'host directives are not allowed inside #if blocks'); continue; }
					if (/\/\*/.test(raw[i].replace(/\/\/.*$/, ''))) { this.err(rel, n, 'a block comment on a host directive line is not allowed'); continue; }
					if (/\\\s*$/.test(raw[i])) { this.err(rel, n, 'a host directive cannot continue on the next line'); continue; }
					this.hostDirective(p, m[1], rel, n);
					continue;
				}
			}
			if (p.pendingInput && depth === 0 && c.trim() && !(isPragma && /^\s*#\s*pragma\s+se\b/.test(c))) {
				const d = /^\s*uniform\s+(?:(?:lowp|mediump|highp)\s+)?(sampler\w+)\s+(\w+)\s*;\s*$/.exec(c);
				const pi = p.pendingInput;
				p.pendingInput = null;
				if (!d) this.err(pi.f, pi.n, 'an input directive must be followed by one `uniform sampler2D name;` declaration on a line of its own');
				else this.attach(p, pi, d[1], d[2], rel, n);
			} else if (p.pendingInput && depth > 0 && c.trim()) {
				this.err(p.pendingInput.f, p.pendingInput.n, 'an input directive is not followed by a uniform sampler declaration in the same file');
				p.pendingInput = null;
			}
			if ((p.bytes += Buffer.byteLength(line.t) + 1) > LIMITS.sourceBytes) throw new Stop(`${p.name} is larger than ${LIMITS.sourceBytes >> 10} KiB once the includes are expanded`);
			p.lines.push(line);
		}
		if (cond !== 0 && depth > 0) this.err(rel, raw.length, 'conditional blocks are unbalanced in an included file');
	}

	hostDirective(p, rest, f, n) {
		const m = /^\s+(\w+)(.*)$/.exec(rest);
		if (!m || !Object.hasOwn(KEYS, m[1])) { this.err(f, n, `unknown host command "${m ? m[1] : rest.trim()}": se input or se target`); return; }
		let [, cmd, tail] = m, quoted = null;
		const q = /^\s*"([^"]*)"(.*)$/.exec(tail);
		if (q) { quoted = q[1]; tail = q[2]; }
		const o = this.parseOptions(cmd, tail, f, n);
		if (cmd === 'target') {
			if (p.target.seen) { this.err(f, n, 'a shader file may have at most one se target'); return; }
			if (quoted !== null) { this.err(f, n, 'se target takes options, not a path'); return; }
			p.target = { seen: true, line: n };
			if (o.scale) p.target.scale = +o.scale;
			if (o.size) p.target.size = o.size.split('x').map(Number);
			p.target.format = o.format || 'rgba8';
			p.target.present = o.present || 'nearest';
			if (o.fps) p.target.fps = +o.fps;
			if (/^"[^"]+"$/.test(o.initial)) {
				const t = this.resolve(o.initial.slice(1, -1), f, f, n);
				if (t) p.initialSrc = { rel: t, f, n };
			}
			return;
		}
		if (quoted === null && !Object.keys(o).length) { this.err(f, n, 'se input needs a path or options'); return; }
		p.pendingInput = { f, n, quoted, o };
	}

	attach(p, pi, type, name, f, n) {
		const { quoted, o } = pi, F = pi.f, N = pi.n;
		const input = { name, type, line: N, f: F };
		const wrap = (o.wrap || '').split(',');
		const setSampling = (def) => {
			input.min = o.min || o.filter || def.filter; input.mag = o.mag || o.filter || def.filter;
			input.mip = o.mipmap || 'none';
			input.ws = wrap[0] || def.wrap; input.wt = wrap[1] || wrap[0] || def.wrap;
		};
		if (quoted === null) {
			if (!Object.hasOwn(BUILTIN_SAMPLERS, name)) { this.err(F, N, `"${name}" is not an engine sampler; give a path`); return; }
			if (o.frame) { this.err(F, N, 'frame= does not apply to an engine sampler'); return; }
			input.kind = 'engine';
			if (name !== 'backbuffer' && o.mipmap && o.mipmap !== 'none') this.err(F, N, 'mipmap on a camera is an error');
			setSampling({ filter: 'nearest', wrap: 'clamp' });
			if (name === 'backbuffer') p.history = true;
		} else {
			if (BUILTIN_NAMES.has(name)) { this.err(F, N, `an input cannot replace the builtin uniform "${name}"`); return; }
			const target = this.resolve(quoted, F, F, N);
			if (!target) return;
			const file = this.getFile(target, F, N);
			if (!file) return;
			if (file.kind === 'png' || file.kind === 'jpeg') {
				if (o.frame) { this.err(F, N, 'frame= does not apply to a picture'); return; }
				input.kind = 'image'; input.ref = target;
				const dim = this.picture(target, file, F, N);
				if (type === 'samplerCube') {
					input.cube = true;
					if (o.wrap) this.err(F, N, 'wrap does not apply to a cubemap');
					if (dim && dim[0] !== 6 * dim[1]) this.err(F, N, `a cubemap strip must be six times as wide as high; ${target} is ${dim[0]}x${dim[1]}`);
				} else if (type !== 'sampler2D') this.err(F, N, `${type} cannot read a picture`);
				setSampling({ filter: 'linear', wrap: 'clamp' });
			} else if (file.kind === 'text') {
				if (!this.checkName(target, F, N)) return;
				if (type !== 'sampler2D') { this.err(F, N, `${type} cannot read a pass; use sampler2D`); return; }
				input.kind = 'pass'; input.ref = target; input.frame = o.frame || 'current';
				input.previous = input.frame === 'previous';
				setSampling({ filter: 'nearest', wrap: 'clamp' });
				const q = this.loadPass(target, F, F, N);
				if (input.previous) q.history = true;
				if (target === p.rel && !input.previous) this.err(F, N, 'a pass cannot read its own current frame; use frame=previous');
				p.deps.push(input);
			} else { this.err(F, N, `${path.posix.basename(target)} is neither a picture (PNG, JPEG) nor text`); return; }
		}
		if (type === 'samplerCube' && input.kind !== 'image') this.err(F, N, 'samplerCube reads a picture');
		p.inputs.push(input);
	}

	// A picture of the shader: its size is limited before anybody decodes it.
	picture(rel, file, f, n) {
		if (!this.images.has(rel)) {
			const dim = pictureSize(file.b, file.kind);
			if (!dim) this.err(f, n, `${rel} is not a picture that can be read`);
			else if (dim[0] * dim[1] > LIMITS.imagePixels) this.err(f, n, `${rel} is ${dim[0]}x${dim[1]} pixels; at most ${LIMITS.imagePixels} pixels`);
			this.images.set(rel, { b64: file.b.toString('base64'), mime: file.kind === 'png' ? 'image/png' : 'image/jpeg', dim });
		}
		return this.images.get(rel).dim;
	}

	// Everything reachable from the entry; the order draws current-frame inputs first.
	plan(entryRel) {
		const entry = this.loadPass(entryRel, null, null, 0);
		const reach = new Map(), order = [], state = new Map();
		const visit = (p) => {
			if (reach.has(p.rel)) return;
			reach.set(p.rel, p);
			for (const i of p.inputs) if (i.kind === 'pass') visit(this.passes.get(i.ref));
			if (p.initialSrc) {
				const file = this.getFile(p.initialSrc.rel, p.initialSrc.f, p.initialSrc.n);
				if (file && file.kind !== 'text') {
					if (file.kind === 'other') this.err(p.initialSrc.f, p.initialSrc.n, `${path.posix.basename(p.initialSrc.rel)} is neither a picture (PNG, JPEG) nor text`);
					else { this.picture(p.initialSrc.rel, file, p.initialSrc.f, p.initialSrc.n); p.initialImage = true; }
				} else if (file) { const s = this.loadPass(p.initialSrc.rel, p.rel, p.initialSrc.f, p.initialSrc.n); p.initials.push(s); visit(s); }
			}
		};
		visit(entry);
		const frameSet = new Set();
		const mark = (p) => { if (frameSet.has(p.rel)) return; frameSet.add(p.rel); for (const i of p.inputs) if (i.kind === 'pass') mark(this.passes.get(i.ref)); };
		mark(entry);
		const dfs = (p, trail) => {
			if (state.get(p.rel) === 2) return;
			if (state.get(p.rel) === 1) { const at = trail.indexOf(p.rel); this.err(p.rel, 1, `inputs form a cycle: ${[...trail.slice(at), p.rel].map(x => path.posix.basename(x)).join(' -> ')} (read one with frame=previous)`); return; }
			state.set(p.rel, 1);
			const deps = p.inputs.filter(i => i.kind === 'pass' && !i.previous && i.ref !== p.rel).map(i => i.ref).sort();
			for (const d of deps) dfs(this.passes.get(d), [...trail, p.rel]);
			state.set(p.rel, 2);
			order.push(p);
		};
		dfs(entry, []);
		return { entry, reach, order, frameSet };
	}
}

function loadShader(sandbox, entryRel) {
	const L = new Loader(sandbox);
	let planned = null;
	try { planned = L.plan(entryRel); } catch (e) { if (!(e instanceof Stop)) throw e; L.err(entryRel, 1, e.message); }
	const files = [...L.sources].filter(([, v]) => v).map(([k]) => k).sort();
	const code = [...L.glsl].map(([file, text]) => ({ file, text }));
	if (!planned || L.errors.length) return { errors: L.errors, files, code, job: null, passes: 0 };
	const { entry, reach, order, frameSet } = planned;
	const list = [...reach.values()];
	const job = {
		passes: list.map(p => ({
			id: p.rel, name: p.name, source: p.source, es3: p.version300, history: p.history, frameLoop: frameSet.has(p.rel),
			ftimeMax: p.ftimeMax, target: p.target, initial: p.initialSrc ? p.initialSrc.rel : null,
			inputs: p.inputs.map(i => ({ name: i.name, kind: i.kind, ref: i.ref, cube: !!i.cube, previous: !!i.previous,
				min: i.min, mag: i.mag, mip: i.mip, ws: i.ws, wt: i.wt })),
		})), order: order.map(p => p.rel), entry: entry.rel, images: {}, lineMaps: {},
	};
	for (const p of list) job.lineMaps[p.rel] = p.lines.map(l => l.f ? `${l.f}:${l.n}` : 'generated');
	for (const [k, v] of L.images) job.images[k] = { b64: v.b64, mime: v.mime };
	return { errors: [], files, code, job, passes: job.passes.filter(p => p.frameLoop).length };
}

module.exports = { loadShader, resolveRef, nameProblem, LIMITS, BUILTIN_NAMES, lex };
