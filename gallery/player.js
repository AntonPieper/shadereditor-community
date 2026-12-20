'use strict';
// Runs one shader at a time on a stage (an element that shows its picture), at the size this GPU can
// draw. Nobody knows beforehand what a stranger's shader costs here, so:
//  - at most two frames wait for the GPU at any time (a fence says when one is done), so a slow shader
//    slows itself and not the page;
//  - behind the picture it is tried at a sixteenth of the pixels, then twice as many, as long as the GPU
//    keeps up; it then starts from its beginning at the largest size that did;
//  - if it falls behind later it gets half the pixels, and at the smallest size it is ended;
//  - a frame that is not done after two seconds ends it.
const Player = (() => {
	const LEVELS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1];   // shares of the stage's pixels
	const DENSITY = 2;          // at most this many pixels to a CSS pixel, on each side
	const AHEAD = 2;            // frames the GPU may have waiting
	const TRIAL = 6, PATIENCE = 1, WARM = 2;   // frames at each size; how many it may miss; those not counted (a new size costs once)
	const WINDOW = 30;          // frames of the screen after which it is judged again
	const GIVE_UP = 2000;       // ms for one frame
	let run = null, opening = Promise.resolve();

	const size = r => {
		const s = Math.sqrt(LEVELS[r.level]) * Math.min(DENSITY, devicePixelRatio || 1);
		return [Math.max(1, Math.round(r.stage.clientWidth * s)), Math.max(1, Math.round(r.stage.clientHeight * s))];
	};
	const count = r => { r.ticks = r.missed = r.drawn = 0; };

	/**
	 * Run `job` (a file of runs/) on `stage`. `touch`: the shader reads a finger. `ended(why)` is called
	 * when it ends by itself: 'none' (no WebGL 2), 'compile', 'lost' or 'heavy'.
	 */
	async function start(stage, job, touch, ended) {
		stop();
		const r = run = { stage, ended, level: 0, queue: [], last: -1, begin: null, trial: true, paused: false, fingers: new Map(), lastTouch: null };
		count(r);
		stage.dataset.state = 'starting';
		// The runtime has one context: the one before has to be through with opening.
		const before = opening;
		let done; opening = new Promise(f => { done = f; });
		await before;
		try {
			if (run !== r) return;
			const canvas = r.canvas = document.createElement('canvas');
			canvas.setAttribute('aria-hidden', 'true');
			canvas.addEventListener('webglcontextlost', () => end(r, 'lost'));
			stage.append(canvas);
			let failed;
			try { failed = await Runtime.open(job, ...size(r), 60, null, null, canvas); } catch (e) { failed = { none: true }; }
			r.open = true;
			if (run !== r) { release(r); return; }
			if (failed) { end(r, failed.none ? 'none' : Runtime.context().isContextLost() ? 'lost' : 'compile'); return; }
			Runtime.reset();
			if (touch) listen(r);
			r.watch = new ResizeObserver(() => { if (run === r) Runtime.resize(...size(r)); });
			r.watch.observe(stage);
			r.raf = requestAnimationFrame(now => tick(r, now));
		} finally { done(); }
	}

	function release(r) {
		cancelAnimationFrame(r.raf);
		if (r.watch) r.watch.disconnect();
		if (r.canvas) r.canvas.remove();
		if (r.open && Runtime.context() && Runtime.context().canvas === r.canvas) Runtime.close();
		r.stage.dataset.state = 'still';
	}
	function end(r, why) {
		if (run !== r) return;
		stop();
		r.ended(why);
	}
	/** End what runs, if anything does; its picture is what is left. */
	function stop() {
		const r = run;
		run = null;
		if (r) release(r);
	}

	function tick(r, now) {
		if (run !== r) return;
		r.raf = requestAnimationFrame(next => tick(r, next));
		const gl = Runtime.context();
		if (r.paused) {   // the time the page was hidden did not pass for the shader
			r.paused = false;
			if (r.begin !== null) r.begin += now - r.last;
			for (const q of r.queue) q.at = now;
			r.last = now;
		}
		while (r.queue.length && gl.getSyncParameter(r.queue[0].sync, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(r.queue.shift().sync);
		const behind = r.queue.length >= AHEAD;
		if (now > r.last) { r.ticks++; if (behind && r.drawn > WARM) r.missed++; }
		r.last = now;
		if (behind) {
			if (now - r.queue[0].at > GIVE_UP) end(r, 'heavy');
			return;
		}
		if (!judge(r, now)) return;
		draw(r, now);
		const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
		gl.flush();
		if (sync) r.queue.push({ sync, at: now });
		r.drawn++;
	}

	/** Which size the next frame has; false when it was ended. */
	function judge(r, now) {
		if (r.trial) {
			if (r.drawn < TRIAL) return true;
			const keeps = r.missed <= PATIENCE;
			if (keeps && r.level < LEVELS.length - 1) { r.level++; Runtime.resize(...size(r)); count(r); return true; }
			if (!keeps && r.level > 0) { r.level--; Runtime.resize(...size(r)); }
			r.trial = false;
			Runtime.reset();
			r.begin = null;
			r.stage.dataset.state = 'running';
			count(r);
			return true;
		}
		if (r.ticks < WINDOW) return true;
		if (r.missed > WINDOW / 2 && r.level > 0) { r.level--; Runtime.resize(...size(r)); }
		else if (r.missed > WINDOW * 0.9) { end(r, 'heavy'); return false; }
		count(r);
		return true;
	}

	function draw(r, now) {
		if (r.begin === null) r.begin = now;
		const t = (now - r.begin) / 1000, S = Runtime.sensors(t), d = new Date();
		S.fingers = [...r.fingers.values()];
		S.lastTouch = r.lastTouch;
		S.daytime = [d.getHours(), d.getMinutes(), d.getSeconds()];
		S.date = [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000];
		Runtime.frame(t, S);
		Runtime.present();
		for (const [id, f] of r.fingers) if (f.up) r.fingers.delete(id);   // a short tap is seen for one frame at least
	}

	// Fingers as the runtime has them: 0..1 of the surface, y up, `start` where it came down.
	function listen(r) {
		const at = e => { const b = r.canvas.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height]; };
		const move = (e, f) => { [f[0], f[1]] = at(e); if (r.fingers.values().next().value === f) r.lastTouch = { pos: [f[0], f[1]], start: f.start }; };
		r.canvas.addEventListener('pointerdown', e => {
			if (e.button !== 0) return;
			r.canvas.setPointerCapture(e.pointerId);
			const f = at(e); f.start = [...f];
			r.fingers.set(e.pointerId, f);
			move(e, f);
		});
		r.canvas.addEventListener('pointermove', e => { const f = r.fingers.get(e.pointerId); if (f && !f.up) move(e, f); });
		for (const type of ['pointerup', 'pointercancel']) r.canvas.addEventListener(type, e => { const f = r.fingers.get(e.pointerId); if (f) f.up = true; });
		r.canvas.addEventListener('contextmenu', e => e.preventDefault());
	}

	document.addEventListener('visibilitychange', () => {
		const r = run;
		if (!r || !r.raf) return;
		cancelAnimationFrame(r.raf);
		if (document.hidden) r.paused = true; else r.raf = requestAnimationFrame(now => tick(r, now));
	});

	return { start, stop };
})();
