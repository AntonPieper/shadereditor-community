import { CannotOpen, Engine } from './engine.js';
import { Fingers } from './fingers.js';
import { Quality } from './quality.js';
/** At most this many pixels to a CSS pixel, on each side. */
const DENSITY = 2;
/** Frames the GPU may have waiting. */
const AHEAD = 2;
/** How long one frame may take, in ms. */
const GIVE_UP = 2000;
/** How often it is looked whether the screen has frames at all, in ms. */
const LOOK = 500;
/** How long a lost context may take to say so after its calls began to fail, in ms; Chrome needs one task. */
const TOLD = 100;
/** Kept once the site had a context: from then on a browser that gives none has WebGL 2 and refuses it. */
const HAD = 'webgl2';
function keepHad() {
    try {
        localStorage.setItem(HAD, '');
    }
    catch {
        // then only what the browser says tells
    }
}
/** Whether a browser that gave no context, and said this, refuses one it could give. */
function isRefusal(said) {
    try {
        if (localStorage.getItem(HAD) !== null)
            return true;
    }
    catch {
        // nothing was kept
    }
    return /context loss/i.test(said); // Chrome: "Web page caused context loss and was blocked"
}
let running = null;
/** Run a shader on a stage; what ran before is ended. */
export async function start(stage, job, options) {
    stop();
    const run = new Run(stage, why => {
        if (running !== run)
            return;
        stop();
        options.ended(why);
    });
    running = run;
    await run.open(job, options);
}
/** Let the shader's own sound be heard, or not: from a tap. */
export function setAudible(isAudible) {
    running?.setAudible(isAudible);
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
    /** The frames the GPU has not finished, and for how long each has waited, in ms. */
    waiting = [];
    request = 0;
    /** When the screen had its last frame. */
    last = -1;
    /** For so long the page was hidden, which is no time for the shader. */
    hidden = 0;
    wasHidden = false;
    /** The screen's last frame when it was looked last, and how often in a row there was no other while the GPU drew. */
    seen = -1;
    stalled = 0;
    isHeavy = false;
    constructor(stage, end) {
        this.stage = stage;
        this.end = why => {
            // Whatever was noticed first of a context that is gone: the browser stopped the shader.
            if (this.engine?.isLost)
                why = 'lost';
            this.isHeavy = why === 'heavy';
            end(why);
        };
    }
    /** Open the shader and try how large it can be; the stage says when it is `running`. */
    async open(job, { module, touch, built, allowed, deaf, standsIn, unmoved, speaker, sounds }) {
        const { canvas, stage, over: { signal } } = this;
        stage.dataset.state = 'starting';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.addEventListener('webglcontextlost', () => this.end('lost'), { signal });
        let said = '';
        canvas.addEventListener('webglcontextcreationerror', event => { said = event.statusMessage; }, { signal });
        stage.append(canvas);
        // Building holds the page up, for seconds with a heavy shader: the browser first shows that it has begun.
        await painted();
        if (signal.aborted) {
            void speaker?.close();
            return;
        }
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
                unmoved,
                speaker,
                sounds: isHeard => { if (!signal.aborted)
                    sounds?.(isHeard); },
                isTried: () => this.quality.isTried,
                over: signal,
            });
        }
        catch (thrown) {
            const why = thrown instanceof CannotOpen ? thrown.why : 'none';
            // Without a `CannotOpen` it is not known whether there was a context.
            if (thrown instanceof CannotOpen && why !== 'none')
                keepHad();
            this.end(thrown instanceof CannotOpen && why === 'none' && isRefusal(said) ? 'refused' : why);
            return;
        }
        keepHad();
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
        const timer = setInterval(() => this.look(), LOOK);
        signal.addEventListener('abort', () => clearInterval(timer));
        document.addEventListener('visibilitychange', () => this.followVisibility(engine), { signal });
        // It may have been hidden, or shown, while it was opened.
        this.followVisibility(engine);
    }
    close() {
        this.over.abort();
        cancelAnimationFrame(this.request);
        this.canvas.remove();
        this.engine?.close(this.isHeavy || this.stalled > 0);
        this.stage.dataset.state = 'still';
    }
    setAudible(isAudible) {
        this.engine?.setAudible(isAudible);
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
        this.last = now;
    }
    /**
     * Whether the programs of the newest frame are built. Until then nothing else is drawn or judged; the two seconds
     * of the frames that wait begin when they are.
     */
    hasBuilt(engine) {
        const newest = this.waiting.at(-1);
        if (!newest?.isBuilt)
            return true;
        if (!newest.isBuilt())
            return false;
        newest.isBuilt = null;
        for (const frame of this.waiting)
            frame.waited = 0;
        // What was tried while nothing was there to draw with says nothing: the trial sees it as it starts.
        if (this.quality.isTried)
            engine.restart();
        return true;
    }
    /** A GPU that hangs at a frame may leave the screen without any, and `tick` is not called: a timer still is. */
    look() {
        const [oldest] = this.waiting;
        const isBuilding = this.waiting.at(-1)?.isBuilt?.() === false;
        const isStalled = this.last === this.seen && !document.hidden && !isBuilding && oldest?.isDone() === false;
        this.seen = this.last;
        this.stalled = isStalled ? this.stalled + 1 : 0;
        if (this.stalled * LOOK >= GIVE_UP)
            this.end('heavy');
    }
    /** The screen has a frame. */
    tick(engine, now) {
        this.requestFrame(engine);
        if (this.wasHidden)
            this.skipHiddenTime(now);
        // A longer pause is one of the page, which the browser may hold up; a GPU that hangs is seen by `look`.
        const passed = Math.min(now - this.last, LOOK);
        for (const frame of this.waiting)
            frame.waited += passed;
        if (!this.hasBuilt(engine)) {
            this.last = now;
            return;
        }
        while (this.waiting[0]?.isDone())
            this.waiting.shift();
        const [oldest] = this.waiting;
        const isBehind = this.waiting.length >= AHEAD;
        if (now > this.last)
            this.quality.countTick(isBehind, passed);
        this.last = now;
        if (oldest && oldest.waited > GIVE_UP) {
            this.end('heavy');
            return;
        }
        if (isBehind)
            return;
        switch (this.quality.judge()) {
            case 'resize':
                engine.resize(this.size());
                break;
            case 'begin':
                engine.resize(this.size());
                engine.restart();
                engine.setAudible(true);
                this.stage.dataset.state = 'running';
                break;
            case 'same':
        }
        // A shader that rests, or draws seldom, has nothing for the GPU now; it keeps up.
        const drew = engine.frame();
        if (engine.isRefused) {
            // A context that is just being lost refuses a size too: `end` sees which it was, once that is known.
            cancelAnimationFrame(this.request);
            setTimeout(() => this.end('size'), TOLD);
            return;
        }
        const isBuilt = engine.takeBuild();
        if (drew || isBuilt)
            this.waiting.push({ isDone: engine.fence(), waited: 0, isBuilt });
        this.quality.countDrawn();
    }
}
