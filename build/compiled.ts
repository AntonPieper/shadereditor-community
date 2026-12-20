// Where `npm run compile` writes what runs in a browser.
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.join(import.meta.dirname, '..', 'dist');

/** The compiled files of a folder of this repository. */
export function compiled(folder: string): string {
	const dir = path.join(DIST, folder);
	if (!fs.existsSync(dir)) throw new Error('the scripts of the page are not compiled: npm ci --ignore-scripts, then npm run compile');
	return dir;
}
