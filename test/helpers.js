'use strict';
// Fixtures: git repositories made on this computer, reached through the address of a host that does
// not exist (https://git.test/...). git's own url.<base>.insteadOf sends such an address to a local
// folder, so that the whole build runs, clone and all, with no host and no network.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOST = 'https://git.test/';
const tmp = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args],
	{ cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: os.tmpdir(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_COMMITTER_DATE: process.env.GIT_COMMITTER_DATE || '2026-01-15T12:00:00Z', GIT_AUTHOR_DATE: process.env.GIT_COMMITTER_DATE || '2026-01-15T12:00:00Z' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A world of repositories under `root`: https://git.test/<name> is root/<name>. */
function world() {
	const root = tmp('community-world-');
	process.env.GIT_CONFIG_COUNT = '1';
	process.env.GIT_CONFIG_KEY_0 = `url.file://${root}/.insteadOf`;
	process.env.GIT_CONFIG_VALUE_0 = HOST;
	process.env.GIT_ALLOW_PROTOCOL = 'file:https';
	return {
		root,
		/** Make (or change) a repository: files is { path: string | Buffer | { link: target } }; null removes. Returns the commit. */
		commit(name, files, { branch = 'main', message = 'm', date } = {}) {
			const dir = path.join(root, name);
			if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); git(dir, 'init', '-q', '-b', branch); }
			else if (git(dir, 'branch', '--show-current') !== branch) { try { git(dir, 'checkout', '-q', branch); } catch (e) { git(dir, 'checkout', '-q', '-b', branch); } }
			for (const [rel, content] of Object.entries(files)) {
				const f = path.join(dir, rel);
				if (content === null) { fs.rmSync(f, { force: true, recursive: true }); continue; }
				fs.mkdirSync(path.dirname(f), { recursive: true });
				fs.rmSync(f, { force: true });
				if (content && typeof content === 'object' && content.link) fs.symlinkSync(content.link, f); else fs.writeFileSync(f, content);
			}
			git(dir, 'add', '-A');
			if (date) process.env.GIT_COMMITTER_DATE = date;
			try { git(dir, 'commit', '-q', '--allow-empty', '-m', message); } finally { if (date) delete process.env.GIT_COMMITTER_DATE; }
			return git(dir, 'rev-parse', 'HEAD');
		},
		rename(name, from, to, opts) {
			const dir = path.join(root, name);
			fs.mkdirSync(path.dirname(path.join(dir, to)), { recursive: true });
			fs.renameSync(path.join(dir, from), path.join(dir, to));
			return this.commit(name, {}, opts);
		},
		remove(name) { fs.rmSync(path.join(root, name), { recursive: true, force: true }); },
	};
}

const MIT = `MIT License

Copyright (c) 2026 Somebody

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
`;

const GOOD = `precision mediump float;
uniform vec2 resolution;
uniform float time;
void main() {
	vec2 uv = gl_FragCoord.xy / resolution;
	gl_FragColor = vec4(uv, 0.5 + 0.5 * sin(time), 1.0);
}
`;

/** A shader that is good, with a variation so that two are not the same file. */
const good = (n = 0) => GOOD.replace('0.5 + 0.5', `${(0.3 + n / 100).toFixed(2)} + 0.5`);

/** A README that lists shaders: [[heading, [[name, path, line]]]]. */
const readme = list => '# Mine\n\n' + list.map(([h, items]) => `## ${h}\n` + items.map(([n, p, l]) => `- [${n}](${p}) ${l || ''}`).join('\n') + '\n').join('\n');


// A PNG of one colour, for a shader that reads a picture.
function png(w = 4, h = 4) {
	const zlib = require('zlib'), { crc32 } = require('../build/zip');
	const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
	const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
	const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 4, 0x80)]);
	return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- the build, run on a scratch place
const assert = require('node:assert/strict');
const { build } = require('../build/build');
const { Chrome } = require('../build/chrome');

const skip = new Chrome().available() ? false : 'no Chrome (set CHROME)';
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));

/** A scratch place with authors.md, and a function that builds into a new site each time, the last one being `previous`. */
function bench(lines) {
	const dir = tmp('community-bench-');
	fs.writeFileSync(path.join(dir, 'authors.md'), '# Authors\n' + lines.map(([n, a]) => `- [${n}](${a})`).join('\n') + '\n');
	fs.writeFileSync(path.join(dir, 'picks.md'), '## Mine\n' + lines.map(([n]) => `- [x](${n}/Good)`).join('\n') + '\n- [gone](nobody/Nothing)\n');
	let n = 0, last = null;
	return {
		dir,
		versions: path.join(dir, 'versions.json'),
		async run(opts = {}) {
			const out = path.join(dir, `site${++n}`), log = [];
			const r = await build({ authorsFile: path.join(dir, 'authors.md'), picksFile: path.join(dir, 'picks.md'), versionsFile: path.join(dir, 'versions.json'),
				out, previous: opts.previous === false ? undefined : last, today: '2026-06-01', log: m => log.push(m), chrome: new Chrome({ timeout: opts.timeout || 60000 }), ...opts });
			last = out; r.out = out; r.log = log; return r;
		},
	};
}

module.exports = { world, git, tmp, HOST, MIT, GOOD, good, readme, png, skip, read, bench };
