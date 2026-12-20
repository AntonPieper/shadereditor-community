// The page: gallery/ copied to the top of the site, its scripts as `npm run compile` has written them. The only
// thing filled in is the address of the list's own repository, which differs for a fork.
import fs from 'node:fs';
import path from 'node:path';
import { compiled } from './compiled.ts';
import type { Site } from './site.ts';

const GALLERY = path.join(import.meta.dirname, '..', 'gallery');

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Write index.html and what it loads. Without a `repository` what links to it is left out. */
export function writePage(site: Site, repository?: string): void {
	if (repository && new URL(repository).protocol !== 'https:') throw new Error('--repository is an https address');
	const address = escapeHtml((repository ?? '').replace(/\/+$/, ''));
	const html = fs.readFileSync(path.join(GALLERY, 'index.html'), 'utf8')
		.replace(/<!--repository-->([\s\S]*?)<!--\/repository-->/g, (_, part: string) => address && part.replaceAll('{repository}', () => address));
	site.write('index.html', html);
	for (const file of ['gallery.css', 'icon.svg']) site.write(file, fs.readFileSync(path.join(GALLERY, file)));
	const scripts = compiled('gallery');
	for (const file of fs.readdirSync(scripts, { recursive: true, encoding: 'utf8' })) {
		if (file.endsWith('.js')) site.write(file.replaceAll(path.sep, '/'), fs.readFileSync(path.join(scripts, file)));
	}
}
