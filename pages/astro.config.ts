// The pages of the site, made from the data the build has written (FORMAT.md). What differs from list to list is
// handed in: SITE, the address the site will have, and DATA, the folder of the data.
import { defineConfig } from 'astro/config';
import { engineFile } from '../build/compiled.ts';

const address = new URL(process.env.SITE || 'http://localhost:8000/');

export default defineConfig({
	site: address.origin,
	base: address.pathname,
	trailingSlash: 'always',
	outDir: process.env.OUT || './dist',
	// The player and the engine as `npm run compile` wrote them: the files the build draws its pictures with.
	publicDir: '../dist/gallery',
	// The pages' Content-Security-Policy allows files of the site and nothing written into a page.
	build: { inlineStylesheets: 'never' },
	// The app's engine has the hash of its content in its name.
	vite: { build: { assetsInlineLimit: 0 }, define: { 'import.meta.env.ENGINE': JSON.stringify(engineFile()) } },
});
