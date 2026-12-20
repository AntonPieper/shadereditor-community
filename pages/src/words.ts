// What the pages say about lists and shaders.
import type { Entry, Group } from '../../format/site.ts';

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
	group: Group;
	onThePhone: string;
	here: string;
}

/** What a browser has not. */
const PHONE: PhoneWords[] = [
	{ group: 'tilt', onThePhone: 'follows how you tilt and turn it', here: 'as if held still' },
	{ group: 'sound', onThePhone: 'listens through the microphone', here: 'in silence' },
	{ group: 'camera', onThePhone: 'looks through the camera', here: 'with a drawn face in place of the camera' },
	{ group: 'phone', onThePhone: 'reads the phone itself, such as its battery or its light sensor', here: 'with fixed values' },
];

const join = (parts: string[]): string => parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** What a shader does on the phone and not here; null when nothing. */
export function phoneSentence({ groups }: Entry): string | null {
	const needed = PHONE.filter(({ group }) => groups.includes(group));
	if (!needed.length) return null;
	return `On the phone it ${join(needed.map(words => words.onThePhone))}. Here it is drawn ${join(needed.map(words => words.here))}.`;
}

/** `1 like`, `2 likes`. */
export const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

export const sizeOf = (bytes: number): string => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
