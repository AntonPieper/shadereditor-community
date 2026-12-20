'use strict';
// The page: gallery/ copied to the top of the site, as it is. The only thing filled in is the address
// of the list's own repository, which differs for a fork.
const fs = require('fs');
const path = require('path');

const FROM = path.join(__dirname, '..', 'gallery');
const FILES = ['gallery.css', 'gallery.js', 'player.js', 'runtime.js', 'icon.svg'];

const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Write index.html and what it loads. Without a `repository` what links to it is left out. */
function writePage(site, repository) {
	if (repository && new URL(repository).protocol !== 'https:') throw new Error('--repository is an https address');
	const html = fs.readFileSync(path.join(FROM, 'index.html'), 'utf8')
		.replace(/<!--repository-->([\s\S]*?)<!--\/repository-->/g, (_, part) => repository ? part.replace(/\{repository\}/g, () => escape(repository.replace(/\/+$/, ''))) : '');
	site.write('index.html', html);
	for (const f of FILES) site.write(f, fs.readFileSync(path.join(FROM, f)));
}

module.exports = { writePage };
