import { drawFace } from './face.js';
import { ACCELEROMETER, GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LIGHT, LINEAR_ACCELERATION, MAGNETIC_FIELD, PRESSURE, PROXIMITY, ROTATION_VECTOR } from './sensors.js';
import { fieldOf, vectorOf } from './rotation.js';
const HALF = Math.SQRT1_2;
/** Held at half a right angle. The rows are east, north and up (rotation.ts). */
const HELD = [1, 0, 0, 0, HALF, -HALF, 0, HALF, HALF];
/** What the sensors of the phone at rest say: m/s², µT, lux, hPa and cm. */
const AT_REST = {
    [ACCELEROMETER]: [0, 6.9, 6.9],
    [GRAVITY]: [0, 6.9, 6.9],
    [LINEAR_ACCELERATION]: [0, 0, 0],
    [MAGNETIC_FIELD]: fieldOf(HELD),
    [GYROSCOPE]: [0, 0, 0],
    [LIGHT]: [400],
    [PRESSURE]: [1013],
    [PROXIMITY]: [5],
    [ROTATION_VECTOR]: vectorOf(HELD),
    [GAME_ROTATION_VECTOR]: vectorOf(HELD),
};
/** Of most phones. */
const SOUND_RATE = 48_000;
const MOTION = [ACCELEROMETER, GYROSCOPE, GRAVITY, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR, GAME_ROTATION_VECTOR];
/** How long a phone's sensors may take to say their first, in ms. */
const FIRST_READING = 2000;
export class Senses {
    /** Who is told; set before a shader is shown. */
    engine;
    gl;
    names;
    options;
    /** What the engine asked for and has not let go of, by its name. */
    sources = new Map();
    sensors = new Set();
    isResting = document.hidden;
    /** The camera's picture, once there is one; until then a drawn face. */
    video = null;
    face = null;
    /** The texture that has the face already. */
    faceIn = 0;
    isCameraOpen = false;
    /** Once asked: the engine asks in every frame of a shader with a sound. */
    rate = 0;
    constructor(gl, names, options) {
        this.gl = gl;
        this.names = names;
        this.options = options;
    }
    /** The part of site.Page that is about the phone. */
    asked() {
        return {
            watchSensor: (type) => this.watchSensor(type),
            leaveSensor: (type) => this.leaveSensor(type),
            watch: (what) => this.watch(what),
            leave: (what) => this.close(what),
            soundRate: () => this.rate ||= this.options.speaker ? this.options.speaker.sampleRate : this.options.isLive ? soundRate() : SOUND_RATE,
            openCamera: (isFront) => this.openCamera(isFront),
            closeCamera: () => this.closeCamera(),
            drawCamera: (texture) => this.drawCamera(texture),
            cameraWidth: () => this.picture().width,
            cameraHeight: () => this.picture().height,
        };
    }
    watchSensor(type) {
        this.sensors.add(type);
        if (MOTION.includes(type))
            this.openMotion();
        return new Float32Array(AT_REST[type] ?? []);
    }
    openMotion() {
        this.open('motion', async () => {
            if (!await (this.options.allowed ?? true)) {
                this.options.unmoved?.();
                return null;
            }
            const { open } = await import('./sources/motion.js');
            let hasAnswered = false;
            const source = open(this.engine, this.sensors, () => { hasAnswered = true; });
            const timer = setTimeout(() => { if (!hasAnswered && !document.hidden)
                this.options.unmoved?.(); }, FIRST_READING);
            return { ...source, close: () => { clearTimeout(timer); source.close(); } };
        });
    }
    leaveSensor(type) {
        this.sensors.delete(type);
        if (!MOTION.some(other => this.sensors.has(other)))
            this.close('motion');
    }
    watch(what) {
        const { engine } = this;
        switch (what) {
            case 'playback':
                if (this.options.isLive)
                    this.options.standsIn?.();
                break;
            case 'night':
                engine.night(true);
                this.open(what, async () => watchNight(engine));
                break;
            case 'battery':
                engine.battery(70, false);
                this.open(what, async () => (await import('./sources/battery.js')).open(engine));
                break;
            case 'microphone':
                this.open(what, async () => (await import('./sources/microphone.js')).open(engine).catch(thrown => {
                    this.options.deaf?.();
                    throw thrown;
                }));
        }
    }
    /** A new size closes the camera and opens it again at once: it goes on. */
    openCamera(isFront) {
        this.isCameraOpen = true;
        this.faceIn = 0;
        this.open('camera', async () => (await import('./sources/camera.js')).open(isFront, video => { this.video = video; this.faceIn = 0; }));
    }
    closeCamera() {
        this.isCameraOpen = false;
        queueMicrotask(() => { if (!this.isCameraOpen)
            this.close('camera'); });
    }
    picture() {
        const { video } = this;
        if (this.hasVideo(video))
            return { width: video.videoWidth, height: video.videoHeight };
        return this.face ??= drawFace();
    }
    hasVideo(video) {
        return video !== null && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
    }
    drawCamera(texture) {
        const { gl, video } = this;
        const isLive = this.hasVideo(video);
        if (!isLive && this.faceIn === texture)
            return;
        gl.bindTexture(gl.TEXTURE_2D, this.names.texture(texture));
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, isLive ? video : this.face ??= drawFace());
        this.faceIn = isLive ? 0 : texture;
    }
    open(what, load) {
        if (!this.options.isLive || this.sources.has(what))
            return;
        this.sources.set(what, new Slot(load, this.isResting));
    }
    close(what) {
        for (const [name, slot] of this.sources) {
            if (what !== undefined && name !== what)
                continue;
            this.sources.delete(name);
            slot.close();
        }
    }
    update() {
        for (const { source } of this.sources.values())
            source?.update?.();
    }
    rest() {
        this.isResting = true;
        for (const slot of this.sources.values())
            slot.rest();
    }
    resume() {
        if (!this.isResting)
            return;
        this.isResting = false;
        for (const slot of this.sources.values())
            slot.resume();
    }
}
/** A source that may still be on its way; none is sent for while the page is hidden. One that is refused, or not there, never comes. */
class Slot {
    source = null;
    load;
    isLoading = false;
    isClosed = false;
    isResting;
    constructor(load, isResting) {
        this.load = load;
        this.isResting = isResting;
        if (!isResting)
            this.begin();
    }
    begin() {
        this.isLoading = true;
        this.load().then(source => {
            if (this.isClosed)
                return source?.close();
            this.source = source;
            if (this.isResting)
                source?.rest?.();
        }).catch(() => { });
    }
    close() {
        this.isClosed = true;
        this.source?.close();
    }
    rest() {
        this.isResting = true;
        this.source?.rest?.();
    }
    resume() {
        this.isResting = false;
        if (this.isLoading)
            this.source?.resume?.();
        else
            this.begin();
    }
}
/** What a microphone gives here a second, as sources/microphone.ts opens it. */
function soundRate() {
    try {
        const context = new AudioContext();
        void context.close();
        return context.sampleRate;
    }
    catch {
        return SOUND_RATE; // it knows no sound, or gives none
    }
}
/** Whether the browser is set to dark. */
function watchNight(engine) {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const tell = () => engine.night(dark.matches);
    dark.addEventListener('change', tell);
    tell();
    return { close: () => dark.removeEventListener('change', tell) };
}
