// What a finger did, as the app's engine takes it (Touch.Place): the finger's number 0 to 9, what it does, when in
// milliseconds, and a value for each axis of Android's that `axes=` can name, in the engine's order.
export const GONE = 0;
export const COMES = 1;
export const THERE = 2;
export const GOES = 3;
/** How many numbers place() gives. */
const LENGTH = 14;
/** Places of several fingers, each in its own order, in the order of their times. */
export function byTime(places) {
    return Array.from({ length: places.length / LENGTH }, (_, i) => places.slice(i * LENGTH, (i + 1) * LENGTH))
        .sort((a, b) => (a[2] ?? 0) - (b[2] ?? 0)).flat();
}
export function place(finger, does, time, values) {
    const { x, y, pressure = 0, size = 0, touchMajor = 0, touchMinor = 0, toolMajor = 0, toolMinor = 0, orientation = 0, tilt = 0, distance = 0 } = values;
    return [finger, does, time, x, y, pressure, size, touchMajor, touchMinor, toolMajor, toolMinor, orientation, tilt, distance];
}
