// What the pages say about lists and shaders.
import type { Group } from '../../format/site.ts';

export const SITE_NAME = 'Community shaders';

export interface ListWords {
	key: 'new' | Group;
	name: string;
	line: string;
}

/** In the order shown; each only when it holds something. */
export const LISTS: ListWords[] = [
	{ key: 'new', name: 'New', line: 'What was added last comes first.' },
	{ key: 'wallpaper', name: 'Wallpapers', line: 'Their authors made them for the home screen.' },
	{ key: 'touch', name: 'Touch', line: 'They answer your finger.' },
	{ key: 'tilt', name: 'Tilt', line: 'They follow how you hold the phone.' },
	{ key: 'sound', name: 'Sound', line: 'They listen through the microphone.' },
	{ key: 'camera', name: 'Camera', line: 'They look through the camera.' },
	{ key: 'clock', name: 'Clock', line: 'They know the date and the time.' },
	{ key: 'phone', name: 'Phone', line: 'They read the phone itself: its battery, its light sensor, its notifications.' },
	{ key: 'multipass', name: 'Multipass', line: 'Each frame is drawn in several passes that build on one another.' },
];

interface PhoneWords {
	/** The uniforms of the app that no browser gives. */
	names: string[];
	onThePhone: string;
	here: string;
}

/** What no browser has, whatever it is told: a shader that reads none of these is drawn here as on the phone. (The magnetic field turns with the phone; its strength and its slope are made up.) */
export const NOT_GIVEN: PhoneWords[] = [
	{ names: ['magnetic', 'inclination', 'inclinationMatrix', 'input magneticReadings'], onThePhone: 'feels the magnetic field of the earth', here: 'with that of central Europe' },
	{ names: ['light', 'pressure', 'proximity', 'input lightReadings', 'input pressureReadings', 'input proximityReadings'], onThePhone: 'reads its light, pressure or proximity sensor', here: 'with fixed readings of them' },
	{ names: ['notificationCount', 'lastNotificationTime'], onThePhone: 'counts its notifications', here: 'with fixed notifications' },
	{ names: ['input notificationEvents'], onThePhone: 'reads its notifications', here: 'without any' },
	{ names: ['input batteryReadings'], onThePhone: 'reads the current of its battery', here: 'without it' },
	{ names: ['input gyroscopeUncalibratedReadings', 'input magneticUncalibratedReadings'], onThePhone: 'reads its sensors uncalibrated', here: 'without these' },
	{ names: ['input cameraBackExposures', 'input cameraFrontExposures'], onThePhone: 'reads how long its camera exposes', here: 'without that' },
	{ names: ['weatherAge', 'weatherTemperature', 'weatherRain', 'weatherSnow', 'weatherCloudCover', 'weatherWind', 'weatherVisibility', 'weatherThunder'], onThePhone: 'reads the weather', here: 'on a dry, calm day' },
	{ names: ['location'], onThePhone: 'reads where it is', here: 'without a place' },
	{ names: ['mediaVolume'], onThePhone: 'reads the media volume', here: 'at a fixed volume' },
	{ names: ['keep'], onThePhone: 'keeps what you made of it', here: 'from the beginning each time' },
];

/** The uniforms that a person has to allow the page to read on an iPhone. */
export const MOTION = ['gravity', 'linear', 'gyroscope', 'rotationVector', 'rotationMatrix', 'orientation',
	'input accelerometerReadings', 'input gyroscopeReadings', 'input magneticReadings'];

const join = (parts: string[]): string => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** What a shader that reads these uniforms does on the phone and not here; null when nothing. */
export function phoneSentence(uses: ReadonlySet<string>): string | null {
	const needed = NOT_GIVEN.filter(({ names }) => names.some(name => uses.has(name)));
	if (!needed.length) return null;
	return `On the phone it ${join(needed.map(words => words.onThePhone))}. Here it is drawn ${join(needed.map(words => words.here))}.`;
}

/** `1 like`, `2 likes`. */
export const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

export const sizeOf = (bytes: number): string => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
