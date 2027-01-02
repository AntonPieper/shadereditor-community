import { fieldOf, gravityOf, matrixOf, vectorOf } from '../rotation.js';
import { ACCELEROMETER, GAME_ROTATION_VECTOR, GRAVITY, GYROSCOPE, LINEAR_ACCELERATION, MAGNETIC_FIELD, ROTATION_VECTOR } from '../sensors.js';
const RAD = Math.PI / 180;
const triple = (from) => from && from.x !== null && from.y !== null && from.z !== null ? [from.x, from.y, from.z] : null;
/** Tell the engine what the phone does. `wanted` has the sensors it reads, which may change; `answered`: it says something. */
export function open(engine, wanted, answered = () => { }) {
    const tell = (type, values, time) => {
        if (wanted.has(type))
            engine.sensed(type, new Float32Array(values), time);
    };
    // WebKit on iOS (the only one that has a compass heading) gives CoreMotion's numbers as they are: the acceleration with
    // gravity and the user's acceleration have the opposite sign of Android's and of the W3C's (a phone flat on a table
    // has z = -9.8, one pushed to the right x < 0).
    const sign = 'webkitCompassHeading' in DeviceOrientationEvent.prototype ? -1 : 1;
    const hasAbsolute = 'ondeviceorientationabsolute' in window;
    let liesKnown = false;
    /** The absolute event has spoken. A phone without a compass has none, and north is then where the plain one has it. */
    let northKnown = false;
    /** The last reading of the compass. */
    let field = null;
    const tellNorth = (alpha, beta, gamma, time) => {
        const matrix = matrixOf(alpha, beta, gamma);
        field = fieldOf(matrix);
        tell(MAGNETIC_FIELD, field, time);
        tell(ROTATION_VECTOR, vectorOf(matrix), time);
        // A browser that has no plain event.
        if (!liesKnown)
            tellLies(matrix, time);
    };
    const tellLies = (matrix, time) => {
        tell(GRAVITY, gravityOf(matrix), time);
        tell(GAME_ROTATION_VECTOR, vectorOf(matrix), time);
    };
    const relative = (event) => {
        const { alpha, beta, gamma, timeStamp, webkitCompassHeading: heading } = event;
        if (alpha === null || beta === null || gamma === null)
            return;
        answered();
        liesKnown = true;
        tellLies(matrixOf(alpha, beta, gamma), timeStamp);
        if (!northKnown)
            tellNorth(typeof heading === 'number' ? 360 - heading : alpha, beta, gamma, timeStamp);
    };
    const absolute = ({ alpha, beta, gamma, timeStamp }) => {
        if (alpha === null || beta === null || gamma === null)
            return;
        answered();
        northKnown = true;
        tellNorth(alpha, beta, gamma, timeStamp);
    };
    const move = ({ accelerationIncludingGravity, acceleration, rotationRate, timeStamp }) => {
        const total = triple(accelerationIncludingGravity);
        const user = triple(acceleration);
        // The W3C's alpha, beta and gamma are the rates about x, y and z, turned as Android's are, in degrees a second.
        const { alpha = null, beta = null, gamma = null } = rotationRate ?? {};
        const rate = triple({ x: alpha, y: beta, z: gamma });
        if (rate || total)
            answered();
        if (rate)
            tell(GYROSCOPE, rate.map(value => value * RAD), timeStamp);
        if (total)
            tell(ACCELEROMETER, total.map(value => sign * value), timeStamp);
        if (user)
            tell(LINEAR_ACCELERATION, user.map(value => sign * value), timeStamp);
        if (total && user && !liesKnown)
            tell(GRAVITY, total.map((value, i) => sign * (value - (user[i] ?? 0))), timeStamp);
        if (total && !user)
            engine.felt(new Float32Array(total.map(value => sign * value)), timeStamp, !liesKnown);
    };
    addEventListener('devicemotion', move);
    addEventListener('deviceorientation', relative);
    if (hasAbsolute)
        addEventListener('deviceorientationabsolute', absolute);
    return {
        // Android's compass goes on while the phone lies still, and the app smooths over its readings. A browser says
        // nothing until the phone is turned.
        update() {
            if (field)
                tell(MAGNETIC_FIELD, field, performance.now());
        },
        close() {
            removeEventListener('devicemotion', move);
            removeEventListener('deviceorientation', relative);
            if (hasAbsolute)
                removeEventListener('deviceorientationabsolute', absolute);
        },
    };
}
