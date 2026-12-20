// What one page tells the next one in the same tab. A browser may refuse to keep anything; then nothing is told.

/** A page with a list, and what a link back calls it. */
export interface Place {
	address: string;
	name: string;
}

interface Memory {
	/** The list that was last shown. */
	list: Place;
	/** The address of the shader whose entry was tapped in it. */
	tapped: string;
	/** The same, if the keyboard opened it. */
	opened: string | null;
	/** How far down a search was left. */
	scrolled: { address: string; top: number };
}

export function keep<Key extends keyof Memory>(key: Key, value: Memory[Key]): void {
	try {
		sessionStorage.setItem(key, JSON.stringify(value));
	} catch {
		// nothing is told
	}
}

export function recall<Key extends keyof Memory>(key: Key): Memory[Key] | null {
	try {
		return JSON.parse(sessionStorage.getItem(key) ?? 'null') as Memory[Key] | null;
	} catch {
		return null;
	}
}

/** Recall it, once. */
export function take<Key extends keyof Memory>(key: Key): Memory[Key] | null {
	const value = recall(key);
	try {
		sessionStorage.removeItem(key);
	} catch {
		// there was nothing
	}
	return value;
}

/** The page was reached by the browser's back or forward. */
export function isReturn(): boolean {
	const [navigation] = performance.getEntriesByType('navigation');
	return navigation instanceof PerformanceNavigationTiming && navigation.type === 'back_forward';
}
