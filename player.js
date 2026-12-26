import { CannotOpen, Engine } from './engine.js';
import { Fingers } from './fingers.js';
import { Quality } from './quality.js';
/** At most this many pixels to a CSS pixel, on each side. */
const DENSITY = 2;
/** Frames the GPU may have waiting. */
const AHEAD = 2;
/** How long one frame may take, in ms. */
const GIVE_UP = 2000;
let running = null;
/** Run a shader on a stage; what ran before is ended. */
export async function start(stage, job, { module, touch, allowed, deaf, standsIn, built, ended }) {
    stop();
    const run = new Run(stage, why => {
        if (running !== run)
            return;
        stop();
        ended(why);
    });
    running = run;
    await run.open(job, module, touch, built, allowed, deaf, standsIn);
}
/** End what runs, if anything does; its picture is what is left. */
export function stop() {
    const run = running;
    running = null;
    run?.close();
}
/** Resolves once the screen shows the page as it is now. */
function painted() {
    return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
}
/** One shader on its stage, from Run to the end. */
class Run {
    stage;
    /** It has ended by itself. */
    end;
    canvas = document.createElement('canvas');
    quality = new Quality();
    /** Aborted when it is over, whoever ended it. */
    over = new AbortController();
    engine = null;
    /** The frames the GPU has not finished, and when each was given to it. */
    waiting = [];
    request = 0;
    /** When the screen had its last frame. */
    last = -1;
    /** For so long the page was hidden, which is no time for the shader. */
    hidden = 0;
    wasHidden = false;
    constructor(stage, end) {
        this.stage = stage;
        this.end = end;
    }
    /** Open the shader and try how large it can be; the stage says when it is `running`. */
    async open(job, module, touch, built, allowed, deaf, standsIn) {
        const { canvas, stage, over: { signal } } = this;
        stage.dataset.state = 'starting';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.addEventListener('webglcontextlost', () => this.end('lost'), { signal });
        stage.append(canvas);
        // Building holds the page up, for seconds with a heavy shader: the browser first shows that it has begun.
        await painted();
        if (signal.aborted)
            return;
        let engine;
        try {
            engine = await Engine.open(canvas, job, module, {
                size: this.size(),
                now: () => this.last - this.hidden,
                wallClock: () => Date.now(),
                isLive: true,
                allowed,
                deaf,
                standsIn,
            });
        }
        catch (thrown) {
            this.end(thrown instanceof CannotOpen ? thrown.why : 'none');
            return;
        }
        if (signal.aborted) { // it was stopped meanwhile
            engine.close();
            return;
        }
        this.engine = engine;
        built();
        if (touch)
            new Fingers(canvas, engine);
        const observer = new ResizeObserver(() => engine.resize(this.size()));
        observer.observe(stage);
        signal.addEventListener('abort', () => observer.disconnect());
        screen.orientation?.addEventListener('change', () => engine.turn(), { signal });
        document.addEventListener('visibilitychange', () => this.followVisibility(engine), { signal });
        // It may have been hidden, or shown, while it was opened.
        this.followVisibility(engine);
    }
    close() {
        this.over.abort();
        cancelAnimationFrame(this.request);
        this.canvas.remove();
        this.engine?.close();
        this.stage.dataset.state = 'still';
    }
    /** The size of the surface, in pixels. */
    size() {
        const scale = Math.sqrt(this.quality.share) * Math.min(DENSITY, devicePixelRatio || 1);
        const { clientWidth, clientHeight } = this.stage;
        return [Math.max(1, Math.round(clientWidth * scale)), Math.max(1, Math.round(clientHeight * scale))];
    }
    requestFrame(engine) {
        this.request = requestAnimationFrame(now => this.tick(engine, now));
    }
    followVisibility(engine) {
        cancelAnimationFrame(this.request);
        if (document.hidden) {
            this.wasHidden = true;
            engine.rest();
        }
        else {
            engine.resume();
            this.requestFrame(engine);
        }
    }
    /** The time the page was hidden did not pass for the shader. */
    skipHiddenTime(now) {
        this.wasHidden = false;
        this.hidden += now - this.last;
        for (const frame of this.waiting)
            frame.since = now;
        this.last = now;
    }
    /** The screen has a frame. */
    tick(engine, now) {
        this.requestFrame(engine);
        if (this.wasHidden)
            this.skipHiddenTime(now);
        while (this.waiting[0]?.isDone())
            this.waiting.shift();
        const [oldest] = this.waiting;
        const isBehind = this.waiting.length >= AHEAD;
        if (now > this.last)
            this.quality.countTick(isBehind);
        this.last = now;
        if (oldest && now - oldest.since > GIVE_UP) {
            this.end('heavy');
            return;
        }
        if (isBehind)
            return;
        switch (this.quality.judge()) {
            case 'heavy':
                this.end('heavy');
                return;
            case 'resize':
                engine.resize(this.size());
                break;
            case 'begin':
                engine.resize(this.size());
                engine.restart();
                this.stage.dataset.state = 'running';
                break;
            case 'same':
        }
        // A shader that rests, or draws seldom, has nothing for the GPU now; it keeps up.
        const drew = engine.frame();
        if (engine.isRefused) {
            this.end('size');
            return;
        }
        if (drew)
            this.waiting.push({ isDone: engine.fence(), since: now });
        this.quality.countDrawn();
    }
}
