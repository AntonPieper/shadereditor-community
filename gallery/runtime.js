'use strict';
// The one runtime: draws a shader of the project format in WebGL 2 (passes, targets, history, the
// values of a phone at rest). The build draws its checks and pictures with it (build/page.html), and
// the gallery runs the same shaders with it (player.js). One context at a time, opened for one job.
const Runtime = (() => {
let gl, ctx;
const FS = `#version 300 es
precision highp float;`;
const VS3 = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}';
const VS1 = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}';
const COPY = '#version 300 es\nprecision highp float;uniform sampler2D s;uniform vec2 r;uniform bool opaque;out vec4 o;void main(){o=texture(s,gl_FragCoord.xy/r);if(opaque)o.a=1.0;}';

// ---------------------------------------------------------------- sensors and uniforms
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a); return l ? a.map(x => x / l) : a; };
const lerpKeys = (keys, t) => {
	if (t <= keys[0][0]) return keys[0].slice(1);
	for (let i = 0; i + 1 < keys.length; i++) {
		if (t < keys[i + 1][0]) { const f = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); return keys[i].slice(1).map((v, j) => v + f * (keys[i + 1][j + 1] - v)); }
	}
	return keys[keys.length - 1].slice(1);
};
// Held at a reading angle, facing north (SensorManager's formulas); landscape turns the phone a quarter.
function derive(S) {
	const A = S.gravity, E = S.magnetic, H0 = cross(E, A), nh = Math.hypot(...H0);
	S.rot = null;
	if (nh < 0.1 * Math.hypot(...E) * Math.hypot(...A) || !Math.hypot(...A)) return;
	const H = H0.map(x => x / nh), An = unit(A), M = cross(An, H), R = [H, M, An];
	S.rot = R;
	S.orientation = [Math.atan2(R[0][1], R[1][1]), Math.asin(-R[2][1]), Math.atan2(-R[2][0], R[2][2])];
	const w = Math.sqrt(Math.max(0, 1 + R[0][0] + R[1][1] + R[2][2])) / 2;
	S.rotVec = w > 1e-3 ? [(R[2][1] - R[1][2]) / (4 * w), (R[0][2] - R[2][0]) / (4 * w), (R[1][0] - R[0][1]) / (4 * w)] : [0, 0, 0];
	S.dip = Math.atan2(-dot(E, An), dot(E, M));
}
const CAMERA = [480, 640];   // the size of the drawn face, upright as a phone's camera is
const flatR = R => [R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]];
// The camera's picture fills the surface and is cropped at two sides, as in the app; never stretched.
function cameraFit() {
	const a = ctx.W / ctx.H / (CAMERA[0] / CAMERA[1]), x = Math.min(1, a), y = Math.min(1, 1 / a);
	return { cameraOrientation: [x, 0, 0, y], cameraAddent: [(1 - x) / 2, (1 - y) / 2] };
}
function sensors(t) {
	const J = ctx.job, d = ctx.landscape ? [6.9, 0, 6.9] : [0, 6.9, 6.9];
	const S = { gravity: d, magnetic: ctx.landscape ? [-14.1, 0, -42.4] : [0, -14.1, -42.4], linear: [0, 0, 0], gyroscope: [0, 0, 0], light: [400], pressure: [1013],
		proximity: [5], nightMode: [1], notificationCount: [0], lastNotificationTime: [3600], battery: [0.7], powerConnected: [0],
		mediaVolume: [0.5], micAmplitude: [0], offset: [0.5, 0], startRandom: [0.314], ...cameraFit() };
	Object.assign(S, ctx.set);
	const sc = ctx.script || {};
	for (const k in sc) if (k !== 'touches' && Array.isArray(sc[k])) S[k] = lerpKeys(sc[k], t);
	derive(S);
	// a finger: pointers in 0..1 of the surface, y up
	S.fingers = [];
	for (const f of sc.touches || []) {
		if (t >= f.from && t < f.to) {
			const p = f.path, u = (t - f.from) / Math.max(1e-9, f.to - f.from) * (p.length - 1), i = Math.min(Math.floor(u), p.length - 2), q = u - i;
			S.fingers.push(p.length === 1 ? p[0] : [p[i][0] + q * (p[i + 1][0] - p[i][0]), p[i][1] + q * (p[i + 1][1] - p[i][1])]);
			S.fingers[S.fingers.length - 1].start = p[0];
		}
		if (t >= f.to) S.lastTouch = { pos: f.path[f.path.length - 1], start: f.path[0] };
	}
	if (S.fingers.length) S.lastTouch = { pos: S.fingers[0], start: S.fingers[0].start };
	return S;
}
const z = n => new Array(n).fill(0);
const BUILTIN = {
	time: c => [c.t], runtime: c => [c.t], second: c => [Math.floor(c.t)], subsecond: c => [c.t - Math.floor(c.t)], frame: c => [c.k],
	timeDelta: c => [c.dt], frameRate: () => [ctx.rate], ftime: c => [(c.t % c.p.ftimeMax) / c.p.ftimeMax * 2 - 1],
	resolution: c => [c.W, c.H],
	touch: c => c.S.lastTouch ? [c.S.lastTouch.pos[0] * c.W, c.S.lastTouch.pos[1] * c.H] : [0, 0],
	touchStart: c => c.S.lastTouch ? [c.S.lastTouch.start[0] * c.W, c.S.lastTouch.start[1] * c.H] : [0, 0],
	mouse: (c, ty) => { const l = c.S.lastTouch, down = c.S.fingers.length > 0;
		if (ty === gl.FLOAT_VEC4) return l ? [l.pos[0] * c.W, l.pos[1] * c.H, (down ? 1 : -1) * l.start[0] * c.W, (c.S.fingers.length && c.began ? 1 : -1) * l.start[1] * c.H] : [0, 0, 0, 0];
		return l ? [l.pos[0], l.pos[1]] : [0, 0]; },
	pointerCount: c => [c.S.fingers.length],
	pointers: c => { const a = z(30); c.S.fingers.slice(0, 10).forEach((f, i) => { a[i * 3] = f[0] * c.W; a[i * 3 + 1] = f[1] * c.H; a[i * 3 + 2] = 1; }); return a; },
	rotationVector: c => c.S.rot ? c.S.rotVec : [0, 0, 0],
	rotationMatrix: c => c.S.rot ? flatR(c.S.rot) : z(9),
	orientation: c => c.S.rot ? c.S.orientation : [0, 0, 0],
	inclinationMatrix: c => { const d = c.S.dip || 0, s = Math.sin(d), k = Math.cos(d); return c.S.rot ? [1, 0, 0, 0, k, -s, 0, s, k] : z(9); },
	inclination: c => [c.S.rot ? c.S.dip : 0],
	date: c => c.S.date || [2026, 5, 21, 43200 + c.t],
	daytime: c => { if (c.S.daytime) return c.S.daytime; const s = 43200 + Math.floor(c.t); return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60]; },
};
for (const k of 'gravity linear gyroscope magnetic light pressure proximity nightMode notificationCount lastNotificationTime battery powerConnected mediaVolume micAmplitude offset startRandom cameraOrientation cameraAddent'.split(' ')) BUILTIN[k] = c => c.S[k];

function setUniform(loc, type, v, size) {
	const T = gl;
	switch (type) {
		case T.FLOAT: return T.uniform1fv(loc, v.slice(0, size)); case T.FLOAT_VEC2: return T.uniform2fv(loc, v.slice(0, 2 * size));
		case T.FLOAT_VEC3: return T.uniform3fv(loc, v.slice(0, 3 * size)); case T.FLOAT_VEC4: return T.uniform4fv(loc, v.slice(0, 4 * size));
		case T.INT: return T.uniform1iv(loc, v.slice(0, size).map(Math.round)); case T.INT_VEC2: return T.uniform2iv(loc, v.slice(0, 2).map(Math.round));
		case T.INT_VEC3: return T.uniform3iv(loc, v.slice(0, 3).map(Math.round)); case T.INT_VEC4: return T.uniform4iv(loc, v.slice(0, 4).map(Math.round));
		case T.FLOAT_MAT2: return T.uniformMatrix2fv(loc, false, v.slice(0, 4)); case T.FLOAT_MAT3: return T.uniformMatrix3fv(loc, false, v.slice(0, 9));
		case T.UNSIGNED_INT: return T.uniform1uiv(loc, v.slice(0, size).map(Math.round));
	}
}
const fit = (v, n) => { v = v.slice(0, n); while (v.length < n) v.push(0); return v; };

// ---------------------------------------------------------------- GL objects
function compile(type, src) {
	const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
	return { s, ok: gl.getShaderParameter(s, gl.COMPILE_STATUS), log: gl.getShaderInfoLog(s) };
}
// Chrome holds GLSL ES 1.00 to the loop rules of Appendix A (a loop bound must be constant); the phone's
// driver, on a GLES 3 context, does not. Such a shader is compiled as 3.00 instead, which has no such rule.
const APPENDIX_A = /Loop index|loop condition|Index expression must be constant|for loop|cannot be compared with non-constant/i;
function to300(src) {
	return '#version 300 es\nout highp vec4 fragColor;\n' + src.replace(/^\s*#\s*version\s+100.*$/m, '').replace(/\bgl_FragColor\b/g, 'fragColor')
		.replace(/\btexture(2D|Cube)Lod\b/g, 'textureLod').replace(/\btexture2DProj\b/g, 'textureProj').replace(/\btexture(2D|Cube)\b/g, 'texture');
}
function build(p) {
	let f = compile(gl.FRAGMENT_SHADER, p.source);
	if (!f.ok && !p.es3 && APPENDIX_A.test(f.log)) {
		const g = compile(gl.FRAGMENT_SHADER, to300(p.source));
		if (g.ok) { f = g; p.es3 = true; p.shift = 2; p.source = to300(p.source);   // the job is drawn again for the next picture: keep what compiled
			 (ctx.notes = ctx.notes || []).push(`${p.name}: compiled as GLSL ES 3.00, Chrome enforces the loop rules of ES 1.00 Appendix A that the phone's driver does not`); }
	}
	if (!f.ok) return { pass: p.id, log: f.log };
	const v = compile(gl.VERTEX_SHADER, p.es3 ? VS3 : VS1);
	const prog = gl.createProgram(); gl.attachShader(prog, v.s); gl.attachShader(prog, f.s);
	if (!p.es3) gl.bindAttribLocation(prog, 0, 'a');
	gl.linkProgram(prog);
	if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { pass: p.id, log: gl.getProgramInfoLog(prog) };
	p.prog = prog; p.uniforms = [];
	for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
		const u = gl.getActiveUniform(prog, i), name = u.name.replace(/\[0\]$/, '');
		p.uniforms.push({ name, type: u.type, size: u.size, loc: gl.getUniformLocation(prog, u.name) });
	}
	return null;
}
const FILT = { nearest: () => gl.NEAREST, linear: () => gl.LINEAR };
const WRAP = { clamp: () => gl.CLAMP_TO_EDGE, repeat: () => gl.REPEAT, mirror: () => gl.MIRRORED_REPEAT };
const samplers = new Map();
function sampler(i) {
	const key = [i.min, i.mag, i.mip, i.ws, i.wt].join();
	if (!samplers.has(key)) {
		const s = gl.createSampler();
		const mn = i.mip === 'none' ? FILT[i.min]() : i.mip === 'nearest' ? (i.min === 'nearest' ? gl.NEAREST_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_NEAREST) : (i.min === 'nearest' ? gl.NEAREST_MIPMAP_LINEAR : gl.LINEAR_MIPMAP_LINEAR);
		gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, mn); gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, FILT[i.mag]());
		gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, WRAP[i.ws]()); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, WRAP[i.wt]());
		samplers.set(key, s);
	}
	return samplers.get(key);
}
function newTex(w, h, format, mips) {
	const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
	gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format === 'rgba16f' ? gl.RGBA16F : gl.RGBA8, w, h);
	return t;
}
function clear(tex, w, h) {
	gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
	gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
}
const black = { t2: null, tc: null };
async function decode(img, flip, crop) {
	const blob = new Blob([Uint8Array.from(atob(img.b64), c => c.charCodeAt(0))], { type: img.mime });
	const o = { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
	return crop ? createImageBitmap(blob, crop[0], crop[1], crop[2], crop[3], o) : createImageBitmap(blob, o);
}
async function imageTex(ref, cube, mip) {
	const key = ref + (cube ? '#cube' : '');
	if (ctx.imgTex.has(key)) return ctx.imgTex.get(key);
	const img = ctx.job.images[ref], t = gl.createTexture();
	if (cube) {
		const whole = await decode(img, false), h = whole.height;
		if (whole.width !== 6 * h) throw new Error(`${ref}: a cubemap strip must be six times as wide as high`);
		gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
		for (let f = 0; f < 6; f++) { const b = await decode(img, false, [f * h, 0, h, h]); gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b); }
		if (mip) gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
	} else {
		const b = await decode(img, true);
		gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b);
		if (mip) gl.generateMipmap(gl.TEXTURE_2D);
	}
	const r = { tex: t, cube };
	ctx.imgTex.set(key, r); return r;
}
function cameraPicture() {
	const [w, h] = CAMERA, x = w / 2, y = h * 0.45;
	const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
	const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#2b4a6b'); bg.addColorStop(1, '#8a6a4a'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
	g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
	for (let i = 0; i <= w; i += 40) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); }
	for (let i = 0; i <= h; i += 40) { g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
	g.fillStyle = '#e8b58f'; g.beginPath(); g.ellipse(x, y, 105, 135, 0, 0, 7); g.fill();
	g.fillStyle = '#3a2a22'; g.beginPath(); g.ellipse(x, y - 95, 110, 60, 0, Math.PI, 0); g.fill();
	g.fillStyle = '#fff'; for (const e of [-45, 45]) { g.beginPath(); g.ellipse(x + e, y - 15, 22, 14, 0, 0, 7); g.fill(); }
	g.fillStyle = '#222'; for (const e of [-45, 45]) { g.beginPath(); g.arc(x + e, y - 15, 8, 0, 7); g.fill(); }
	g.strokeStyle = '#a04030'; g.lineWidth = 6; g.beginPath(); g.arc(x, y + 45, 45, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
	['#e33', '#fb2', '#3c4', '#2bd', '#44e', '#b4d'].forEach((col, i) => { g.fillStyle = col; g.fillRect(i * w / 6, h - 40, w / 6, 40); });
	const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
	return t;
}

// ---------------------------------------------------------------- passes
function sizeOf(p) {
	const t = p.target;
	if (t.size) return t.size;
	const s = t.scale || 1; return [Math.max(1, Math.floor(ctx.W * s)), Math.max(1, Math.floor(ctx.H * s))];
}
async function setup() {
	const J = ctx.job; ctx.byId = new Map(J.passes.map(p => [p.id, p]));
	for (const p of J.passes) {
		[p.w, p.h] = sizeOf(p); p.format = p.target.format || 'rgba8';
		p.mipRead = J.passes.some(q => q.inputs.some(i => i.ref === p.id && i.mip !== 'none'));
		p.tex = [newTex(p.w, p.h, p.format, p.mipRead)];
		if (p.history) p.tex.push(newTex(p.w, p.h, p.format, p.mipRead));
		drawable(p);
		p.latest = 0; p.pending = null; p.lastT = undefined;
		p.samplers = p.inputs.map(sampler);
		p.fps = p.target.fps || 0;
	}
	const mips = (ref, cube) => J.passes.some(q => q.inputs.some(j => j.ref === ref && j.cube === cube && j.mip !== 'none'));
	for (const p of J.passes) if (J.images[p.initial]) await imageTex(p.initial, false, mips(p.initial, false));
	for (const p of J.passes) for (const i of p.inputs) if (i.kind === 'image') i.img = await imageTex(i.ref, i.cube, mips(i.ref, i.cube));
}
function drawable(p) {
	gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.tex[0], 0);
	if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`no target of ${p.format} at ${p.w}x${p.h} on this GPU`);
}
// Another size of the surface: the passes that follow it get new targets, with what they held, stretched.
function resize(W, H) {
	if (W === ctx.W && H === ctx.H) return;
	ctx.W = W; ctx.H = H;
	for (const p of ctx.job.passes) {
		const [w, h] = sizeOf(p), old = p.tex;
		if (w === p.w && h === p.h) continue;
		p.tex = old.map(() => newTex(w, h, p.format, p.mipRead));
		old.forEach((t, i) => { copy(t, 'nearest', p.tex[i], w, h); mipmaps(p, p.tex[i]); gl.deleteTexture(t); });
		p.w = w; p.h = h;
	}
	gl.deleteTexture(ctx.surface); ctx.surface = newTex(W, H, 'rgba8', false);
}
function resolve(p, i, initial) {
	if (i.kind === 'engine') {
		if (i.name === 'backbuffer') return p.tex[p.latest];
		return ctx.camera;
	}
	if (i.kind === 'image') return i.img.tex;
	const q = ctx.byId.get(i.ref);
	if (initial || i.previous) return q.tex[q.latest];
	return q.pending !== null ? q.tex[q.pending] : q.tex[q.latest];
}
function drawPass(p, c, target, w, h, initial) {
	gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
	gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
	gl.useProgram(p.prog);
	const units = new Map();
	p.inputs.forEach((i, n) => units.set(i.name, n));
	let spare = p.inputs.length;
	const cc = { ...c, W: w, H: h, p };
	for (const u of p.uniforms) {
		if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_CUBE) {
			let unit = units.get(u.name), cube = u.type === gl.SAMPLER_CUBE;
			gl.activeTexture(gl.TEXTURE0 + (unit === undefined ? spare : unit));
			if (unit === undefined) {
				unit = spare++; gl.activeTexture(gl.TEXTURE0 + unit);
				const tex = u.name === 'backbuffer' && !initial ? p.tex[p.latest] : /^camera(Back|Front)$/.test(u.name) ? ctx.camera : cube ? black.tc : black.t2;
				gl.bindTexture(cube ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, tex);
				gl.bindSampler(unit, u.name === 'backbuffer' || /^camera/.test(u.name) ? ctx.defaultSampler : null);
			}
			else {
				const i = p.inputs[unit], tex = initial && i.name === 'backbuffer' ? black.t2 : resolve(p, i, initial);
				gl.bindTexture(cube ? gl.TEXTURE_CUBE_MAP : gl.TEXTURE_2D, tex); gl.bindSampler(unit, p.samplers[unit]);
			}
			gl.uniform1i(u.loc, unit);
		} else if (Object.hasOwn(BUILTIN, u.name)) setUniform(u.loc, u.type, fit(BUILTIN[u.name](cc, u.type), { [gl.FLOAT]: 1, [gl.FLOAT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4, [gl.INT]: 1, [gl.FLOAT_MAT2]: 4, [gl.FLOAT_MAT3]: 9 }[u.type] * u.size || 1), u.size);
	}
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	for (let n = 0; n < spare; n++) gl.bindSampler(n, null);
}
function mipmaps(p, tex) { if (p.mipRead) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D); } }
// `dst` null: the canvas.
function copy(srcTex, filter, dst, dw, dh, opaque) {
	gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? ctx.fbo : null);
	if (dst) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dst, 0);
	gl.viewport(0, 0, dw, dh); gl.useProgram(ctx.copy.prog);
	gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.bindSampler(0, ctx.copySamplers[filter]);
	gl.uniform1i(gl.getUniformLocation(ctx.copy.prog, 's'), 0); gl.uniform2f(gl.getUniformLocation(ctx.copy.prog, 'r'), dw, dh);
	gl.uniform1i(gl.getUniformLocation(ctx.copy.prog, 'opaque'), opaque ? 1 : 0);
	gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindSampler(0, null);
}
// Before the first frame: black, or what `initial` names, stretched over the target.
function ensureInitial(p, done) {
	if (done.has(p.id)) return; done.add(p.id);
	for (const i of p.inputs) if (i.kind === 'pass') ensureInitial(ctx.byId.get(i.ref), done);
	if (!p.initial) return;
	if (ctx.job.images[p.initial]) { const t = ctx.imgTex.get(p.initial).tex; for (const tx of p.tex) copy(t, 'linear', tx, p.w, p.h); return; }
	const s = ctx.byId.get(p.initial);
	if (!s) return;
	ensureInitial(s, done);
	const tmp = newTex(s.w, s.h, s.format, false);
	drawPass(s, { t: 0, k: 0, dt: 1 / ctx.rate, S: sensors(0) }, tmp, s.w, s.h, true);
	for (const tx of p.tex) copy(tmp, 'linear', tx, p.w, p.h);
	gl.deleteTexture(tmp);
}
function reset() {
	for (const p of ctx.job.passes) { for (const t of p.tex) clear(t, p.w, p.h); p.latest = 0; p.pending = null; p.lastT = undefined; }
	const done = new Set();
	for (const p of ctx.job.passes) ensureInitial(p, done);
}
// As the app's Pace: up to a quarter of a frame early, 25 a second is 25 on average.
function due(p, t) {
	if (!p.fps || p.lastT === undefined) { p.due = t; } else if (t < p.due - 0.25 / ctx.rate) return false;
	if (p.fps) { const late = t - p.due; p.due = (Math.abs(late) < 1e-3 || late >= 1 / p.fps ? t : p.due) + 1 / p.fps; }
	return true;
}
// The entry's fps is the whole picture's: nothing is drawn in between. Any other pass with fps
// is held by itself; its own draws are its frames (frame, timeDelta).
// The picture at `t` seconds with the values `S` (sensors(t), or those with the gallery's own finger and clock).
function frame(t, S) {
	const entry = ctx.byId.get(ctx.job.entry);
	if (!due(entry, t)) return;
	for (const id of ctx.job.order) {
		const p = ctx.byId.get(id);
		if (p !== entry && !due(p, t)) continue;
		const w = p.history ? 1 - p.latest : 0;
		p.count = p.lastT === undefined ? 0 : p.count + 1;
		const c = { t, k: p.count, dt: p.lastT === undefined ? 1 / ctx.rate : t - p.lastT, S, began: S.fingers.length && !ctx.touching };
		drawPass(p, c, p.tex[w], p.w, p.h, false); mipmaps(p, p.tex[w]);
		p.pending = w; p.lastT = t;
	}
	for (const p of ctx.job.passes) if (p.pending !== null) { p.latest = p.pending; p.pending = null; }
	ctx.touching = S.fingers.length > 0;
}

// ---------------------------------------------------------------- what comes out
// The picture of the entry as 8-bit RGBA, bottom row first.
function readSurface() {
	const e = ctx.byId.get(ctx.job.entry), W = ctx.W, H = ctx.H;
	copy(e.tex[e.latest], e.target.present || 'nearest', ctx.surface, W, H, true);
	const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
	return px;
}
// The same picture on the canvas the context was opened for.
function present() {
	const e = ctx.byId.get(ctx.job.entry), cv = gl.canvas;
	if (cv.width !== ctx.W || cv.height !== ctx.H) { cv.width = ctx.W; cv.height = ctx.H; }
	copy(e.tex[e.latest], e.target.present || 'nearest', null, ctx.W, ctx.H, true);
}
function capture() {
	const W = ctx.W, H = ctx.H, px = readSurface(), out = new Uint8ClampedArray(W * H * 4);
	for (let y = 0; y < H; y++) out.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
	const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
	cv.getContext('2d').putImageData(new ImageData(out, W, H), 0, 0);
	return cv;
}
// ---------------------------------------------------------------- a context for one job
// Null when the job can be drawn, else { errors: [{ pass, log }] }. `canvas` is where present() shows it, if anywhere.
async function open(job, W, H, rate, script, set, canvas) {
	if (!canvas) { canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; }
	gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
	if (!gl) throw new Error('no WebGL 2');
	gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear');
	ctx = { job, W, H, rate, set: set || {}, script, landscape: false, imgTex: new Map(), fbo: gl.createFramebuffer(), touching: false };
	samplers.clear();
	gl.bindVertexArray(gl.createVertexArray());
	const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
	const errs = [];
	for (const p of job.passes) { const e = build(p); if (e) errs.push(e); }
	if (errs.length) return { errors: errs };
	ctx.copy = { prog: null }; { const v = compile(gl.VERTEX_SHADER, VS3), f = compile(gl.FRAGMENT_SHADER, COPY), pr = gl.createProgram(); gl.attachShader(pr, v.s); gl.attachShader(pr, f.s); gl.linkProgram(pr); ctx.copy.prog = pr; }
	ctx.copySamplers = {}; ctx.defaultSampler = sampler({ min: 'nearest', mag: 'nearest', mip: 'none', ws: 'clamp', wt: 'clamp' });
	for (const f of ['nearest', 'linear']) { const s = gl.createSampler(); gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, FILT[f]()); gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, FILT[f]()); gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); ctx.copySamplers[f] = s; }
	ctx.surface = newTex(W, H, 'rgba8', false);
	black.t2 = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, black.t2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
	black.tc = gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP, black.tc);
	for (let f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
	ctx.camera = cameraPicture();
	try { await setup(); } catch (e) { return { errors: [{ pass: job.entry, log: 'ERROR: 0:1: ' + e.message }] }; }
	return null;
}
const close = () => { if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context').loseContext(); return ctx.notes || []; };

return { open, close, reset, resize, sensors, frame, present, capture, readSurface, context: () => gl };
})();
