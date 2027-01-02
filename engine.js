import { Gl } from './gl.js';
import { byTime, THERE } from './places.js';
import { Senses } from './senses.js';
export class CannotOpen extends Error {
    why;
    /** What is wrong, in the app's words: "Ink/main.frag:3: …". */
    refusals;
    constructor(why, refusals = []) {
        super(`the shader cannot be opened: ${why}`);
        this.why = why;
        this.refusals = refusals;
    }
}
/** Android's action of fingers that move. */
const MOVE = 2;
export class Engine {
    canvas;
    gl;
    names;
    senses;
    app;
    sound;
    /** What is wrong with the shader, in the app's words. */
    refusals;
    /** The moves that the next frame is told: a browser says those of each finger together, Android all in the order of their times. */
    moves = null;
    isResting = false;
    /** The size the surface is to have with the next frame. */
    size = [0, 0];
    /** Whether the GPU has built what was drawn first; null if nothing was. */
    hasBuilt = null;
    constructor(canvas, gl, names, senses, app, sound, refusals) {
        this.canvas = canvas;
        this.gl = gl;
        this.names = names;
        this.senses = senses;
        this.app = app;
        this.sound = sound;
        this.refusals = refusals;
    }
    /** Open a shader on a canvas of its own, and draw its first frame. Throws CannotOpen. */
    static async open(canvas, { plan, pictures }, module, options) {
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: options.keepsFrame ?? false });
        if (!gl) {
            void options.speaker?.close();
            throw new CannotOpen('none');
        }
        const refusals = [];
        let hasBegun = false;
        let asked = Promise.withResolvers();
        const names = new Gl(gl, options.isTried);
        const senses = new Senses(gl, names, options);
        let sound = null;
        let engine = null;
        try {
            if (plan.sound && options.speaker)
                sound = await openSound(options.speaker, isHeard => options.sounds?.(isHeard));
            const decoded = await Promise.all(pictures.map(picture => decode(gl, picture)));
            const app = module.open(names, Object.assign(senses.asked(), {
                now: options.now,
                wallClock: options.wallClock,
                screenTurn: () => (screen.orientation?.angle ?? 0) / 90,
                ask: () => asked.resolve(),
                begin: () => { hasBegun = true; },
                openSound: () => sound,
                sounds(has) {
                    if (!plan.sound || has)
                        return;
                    sound?.close();
                    options.sounds?.(null);
                },
                refuse(file, line, message) {
                    refusals.push(`${file === null ? '' : `${file}:${line ? `${line}:` : ''} `}${message}`);
                },
            }));
            senses.engine = app;
            if (sound)
                sound.engine = app;
            engine = new Engine(canvas, gl, names, senses, app, sound, refusals);
            const [width, height] = options.size;
            engine.resize(options.size);
            engine.fit();
            app.show({ ...plan, pictures: decoded }, width, height);
            // The engine prepares the pictures while nothing is drawn, and asks for a frame when it has them.
            while (!options.over?.aborted) {
                engine.frame();
                if (hasBegun || refusals.length || gl.isContextLost())
                    break;
                await asked.promise;
                await new Promise(painted => setTimeout(painted, 1));
                asked = Promise.withResolvers();
            }
        }
        catch (thrown) {
            const isLost = gl.isContextLost();
            if (engine)
                engine.close();
            else {
                sound?.close();
                letGo(gl);
            }
            throw isLost ? new CannotOpen('lost') : thrown;
        }
        if (gl.isContextLost() || refusals.length) {
            const why = gl.isContextLost() ? 'lost' : 'compile';
            engine.close();
            throw new CannotOpen(why, refusals);
        }
        return engine;
    }
    /** Give the canvas its size, which empties it; whether it had another. */
    fit() {
        const { canvas, size: [width, height] } = this;
        if (width === canvas.width && height === canvas.height)
            return false;
        canvas.width = width;
        canvas.height = height;
        return true;
    }
    /** Another size of the surface, from the next frame on: until then the canvas shows what it has. */
    resize(size) {
        this.size = size;
    }
    /** The screen was turned, which after half a turn has the size it had. */
    turn() {
        this.app.turned();
    }
    /** The screen has a frame; whether the shader drew one. */
    frame() {
        this.tellMoves();
        this.senses.update();
        this.sound?.update();
        if (this.fit())
            this.app.resize(...this.size);
        return this.app.frame();
    }
    /** The context is lost, maybe before the browser has said so. */
    get isLost() {
        return this.gl.isContextLost();
    }
    /** It was opened and can be drawn no more, as when this GPU has no target of the new size. */
    get isRefused() {
        return this.refusals.length > 0;
    }
    restart() {
        this.app.restart();
    }
    /** Let the shader's own sound be heard, or not; the first time, or after the page was hidden, only a tap can. */
    setAudible(isAudible) {
        this.sound?.setAudible(isAudible);
    }
    touch(action, fingers, places) {
        if (action === MOVE && places[1] === THERE) {
            this.moves = { fingers, places: [...this.moves?.places ?? [], ...places] };
            return;
        }
        this.tellMoves();
        this.tell(action, fingers, places);
    }
    tellMoves() {
        const { moves } = this;
        if (!moves)
            return;
        this.moves = null;
        this.tell(MOVE, moves.fingers, byTime(moves.places));
    }
    tell(action, fingers, places) {
        this.app.touch(action, new Float32Array(fingers), new Float64Array(places));
    }
    /** The page is hidden, or shown again. */
    rest() {
        this.isResting = true;
        this.setAudible(false);
        this.senses.rest();
    }
    resume() {
        if (this.isResting) {
            this.isResting = false;
            this.tellMoves();
            this.app.shown();
        }
        this.senses.resume();
    }
    /** Says when the GPU is through with everything it has been given until now. */
    fence() {
        const { gl } = this;
        return this.signals(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
    }
    /**
     * If programs were drawn for the first time since the last call: says when the GPU has built them.
     */
    takeBuild() {
        const sync = this.names.takeBuilding();
        if (!sync)
            return null;
        this.hasBuilt = this.signals(sync);
        return this.hasBuilt;
    }
    /** Whether a fence has signalled. */
    signals(sync) {
        const { gl } = this;
        gl.flush();
        return () => {
            if (sync && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
                gl.deleteSync(sync);
                sync = null;
            }
            return !sync;
        };
    }
    /** What the canvas shows, as RGBA, 8 bits each, the bottom row first. Waits for the GPU. */
    read() {
        const { gl, canvas: { width, height } } = this;
        const pixels = new Uint8Array(width * height * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (!pixels[3])
            throw new Error('the context is lost'); // the canvas has no alpha: a picture that was read is opaque
        return pixels;
    }
    /**
     * Let go of everything. The canvas is of no more use. `isStuck`: the GPU may be long at a frame. To end a context
     * holds the page up until its frames are done and its programs are built, so that waits for them.
     */
    close(isStuck = false) {
        const { gl } = this;
        this.app.close();
        this.sound?.close();
        this.senses.close();
        this.takeBuild();
        if (!isStuck && this.hasBuilt?.() !== false) {
            letGo(gl);
            return;
        }
        const isDone = this.fence();
        const timer = setInterval(() => {
            if (!isDone() && !gl.isContextLost())
                return;
            clearInterval(timer);
            letGo(gl);
        }, 500);
    }
}
/** What plays the shader's own sound; null when it did not load or cannot play, which stops no picture. */
async function openSound(speaker, tell) {
    try {
        const { Sound } = await import('./sound.js');
        return await Sound.open(speaker, tell);
    }
    catch {
        void speaker.close();
        tell(null);
        return null;
    }
}
/** Free a context now: a browser keeps only so many, and waits for its garbage collector otherwise. */
export function letGo(gl) {
    if (!gl.isContextLost())
        gl.getExtension('WEBGL_lose_context')?.loseContext();
}
/**
 * The numbers in the file, untouched by its colour profile or its alpha: only through a texture does a browser give
 * them. It turns a photograph upright by itself, so the app, which gets no file to look into, does not.
 */
async function decode(gl, { path, mime, b64 }) {
    const bytes = Uint8Array.from(atob(b64), char => char.charCodeAt(0));
    if (mime === 'text/plain' || mime === 'image/x-exr')
        return { path, width: -1, height: -1, pixels: Int32Array.from(bytes) };
    const file = new Blob([bytes], { type: mime });
    const bitmap = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => null);
    if (!bitmap)
        return { path, width: 0, height: 0, pixels: new Int32Array() };
    const { width, height } = bitmap;
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const pixels = new Int32Array(width * height);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    bitmap.close();
    return { path, width, height, pixels };
}
