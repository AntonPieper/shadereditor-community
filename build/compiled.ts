// Where `npm run compile` and `npm run engine` write what runs in a browser.
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.join(import.meta.dirname, '..', 'dist');

/** The compiled files of a folder of this repository. */
export function compiled(folder: string): string {
	const dir = path.join(DIST, folder);
	if (!fs.existsSync(dir)) throw new Error('the scripts of the page are not compiled: npm ci --ignore-scripts, then npm run compile');
	return dir;
}

/** The app's engine has its content's hash in its name, so that a browser may keep it: the file in `dist/gallery/`. */
export const ENGINE_NAME = /^engine-[0-9a-f]{8}\.js$/;

export function engineFile(): string {
	const file = fs.readdirSync(compiled('gallery')).find(name => ENGINE_NAME.test(name));
	if (!file) throw new Error('the app\'s engine is not compiled: npm run engine');
	return file;
}
