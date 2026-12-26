// Fixtures: git repositories made on this computer, reached through the address of a host that does
// not exist (https://git.test/...). git's own url.<base>.insteadOf sends such an address to a local
// folder, so that the whole build runs, clone and all, with no host and no network.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Entry } from '../format/site.ts';
import { build, type BuildOptions, type Report } from '../build/build.ts';
import { Chrome } from '../build/chrome.ts';

const HOST = 'https://git.test/';

export const tmp = (prefix: string): string => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/** The JSON of a file, which the caller knows. */
export const read = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

/** Why a test that draws is skipped: false when it is not. */
export const skip = Chrome.isAvailable() ? false : 'no Chrome (set CHROME)';

/** What must be there: the element a test asked for. */
export function present<T>(value: T | null | undefined, what = 'it'): T {
	if (value === null || value === undefined) throw new Error(`${what} is not there`);
	return value;
}

// ---------------------------------------------------------------- pages
/** The address the sites of the tests are made for. They are served elsewhere, under the same path. */
export const SITE = 'https://list.test/community/';

const PAGES = path.join(import.meta.dirname, '..', 'pages');

/**
 * A whole site: the pages made from the data in `data`, and the data over them, as the workflow does it.
 * Fails when a page has the name of a file of the data.
 */
export function withPages(data: string): string {
	const site = path.join(tmp('community-pages-'), 'site');
	const astro = path.join(PAGES, 'node_modules', '.bin', 'astro');
	const env = { ...process.env, SITE, DATA: data, OUT: site, ASTRO_TELEMETRY_DISABLED: '1' };
	// Astro keeps what it builds from in `.astro/` of the folder it runs in, because the site is outside of it. In `pages/`
	// that is one folder for every build of every test file, which run at the same time: a build then finds another's
	// chunks gone. In a folder of its own, with the packages in reach, a build is alone.
	const alone = tmp('community-astro-');
	fs.symlinkSync(path.join(PAGES, 'node_modules'), path.join(alone, 'node_modules'), 'dir');
	execFileSync(astro, ['build', '--silent', '--root', PAGES], { cwd: alone, env, encoding: 'utf8', stdio: 'pipe' });
	const files = fs.readdirSync(data, { recursive: true, encoding: 'utf8' }).filter(rel => fs.statSync(path.join(data, rel)).isFile());
	const same = files.find(rel => fs.existsSync(path.join(site, rel)));
	if (same !== undefined) throw new Error(`a page has the name of a file of the data: ${same}`);
	fs.cpSync(data, site, { recursive: true });
	return site;
}

// ---------------------------------------------------------------- repositories
function git(cwd: string, date: string, ...args: string[]): string {
	const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false'];
	const env = {
		PATH: process.env.PATH,
		HOME: os.tmpdir(),
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_CONFIG_GLOBAL: os.devNull,
		GIT_COMMITTER_DATE: date,
		GIT_AUTHOR_DATE: date,
	};
	return execFileSync('git', [...identity, ...args], { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** The files of a commit by their paths: what is in them, a symbolic link, or null for one that goes. */
export type Files = Record<string, string | Buffer | { link: string } | null>;

interface CommitOptions {
	date?: string;
}

/** Repositories in a folder: https://git.test/<name> is <root>/<name>. */
export class World {
	readonly root = tmp('community-world-');

	constructor() {
		process.env.GIT_CONFIG_COUNT = '1';
		process.env.GIT_CONFIG_KEY_0 = `url.file://${this.root}/.insteadOf`;
		process.env.GIT_CONFIG_VALUE_0 = HOST;
		process.env.GIT_ALLOW_PROTOCOL = 'file:https';
	}

	/** Make a repository or change one, and return the commit. */
	commit(name: string, files: Files, { date = '2026-01-15T12:00:00Z' }: CommitOptions = {}): string {
		const dir = path.join(this.root, name);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir, { recursive: true });
			git(dir, date, 'init', '-q', '-b', 'main');
		}
		for (const [rel, content] of Object.entries(files)) {
			const file = path.join(dir, rel);
			fs.rmSync(file, { force: true, recursive: true });
			if (content === null) continue;
			fs.mkdirSync(path.dirname(file), { recursive: true });
			if (typeof content === 'object' && 'link' in content) fs.symlinkSync(content.link, file);
			else fs.writeFileSync(file, content);
		}
		git(dir, date, 'add', '-A');
		git(dir, date, 'commit', '-q', '--allow-empty', '-m', 'm');
		return git(dir, date, 'rev-parse', 'HEAD');
	}

	/** Rename a file in a commit of its own. */
	rename(name: string, from: string, to: string, options?: CommitOptions): string {
		const dir = path.join(this.root, name);
		fs.renameSync(path.join(dir, from), path.join(dir, to));
		return this.commit(name, {}, options);
	}

	remove(name: string): void {
		fs.rmSync(path.join(this.root, name), { recursive: true, force: true });
	}
}

export const MIT = `MIT License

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

/** A shader that is good, with a variation so that two are not the same file. */
export const good = (variation = 0): string => `precision mediump float;
uniform vec2 resolution;
uniform float time;
void main() {
	vec2 uv = gl_FragCoord.xy / resolution;
	gl_FragColor = vec4(uv, ${(0.3 + variation / 100).toFixed(2)} + 0.5 * sin(time), 1.0);
}
`;

type Item = [name: string, path: string, line?: string];

/** A README that lists shaders under headings. */
export function readme(sections: [heading: string, items: Item[]][]): string {
	const texts = sections.map(([heading, items]) => {
		const lines = items.map(([name, file, line = '']) => `- [${name}](${file}) ${line}`);
		return `## ${heading}\n${lines.join('\n')}\n`;
	});
	return `# Mine\n\n${texts.join('\n')}`;
}

/** A PNG of one colour, for a shader that reads a picture, or one an author brings. */
export function png(width = 4, height = width): Buffer {
	const chunk = (type: string, data: Buffer): Buffer => {
		const bytes = Buffer.alloc(12 + data.length);
		bytes.writeUInt32BE(data.length, 0);
		bytes.write(type, 4);
		data.copy(bytes, 8);
		bytes.writeUInt32BE(zlib.crc32(bytes.subarray(4, 8 + data.length)), 8 + data.length);
		return bytes;
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8;   // bits a channel
	header[9] = 6;   // RGBA
	const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 4, 0x80)]);
	const rows = zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
	return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- the build, run on a scratch place
/** What a build did, where its site is, and what it said. */
export interface BenchRun extends Report {
	out: string;
	log: string[];
}

interface RunOptions extends Omit<Partial<BuildOptions>, 'previous'> {
	/** How long Chrome may take to open a shader, and for every other call, in ms. */
	building?: number;
	timeout?: number;
	/** There is no site as it was. */
	fresh?: boolean;
}

/** A scratch place with authors.md, which builds into a new site each time, the last one being the previous. */
export class Bench {
	private readonly dir = tmp('community-bench-');
	readonly versions = path.join(this.dir, 'versions.json');
	private runs = 0;
	private last: string | undefined;

	constructor(authors: [name: string, address: string][]) {
		const lines = authors.map(([name, address]) => `- [${name}](${address})`);
		const picks = authors.map(([name]) => `- [x](${name}/Good)`);
		fs.writeFileSync(path.join(this.dir, 'authors.md'), `# Authors\n${lines.join('\n')}\n`);
		fs.writeFileSync(path.join(this.dir, 'picks.md'), `## Mine\n${picks.join('\n')}\n- [gone](nobody/Nothing)\n`);
	}

	async run({ building, timeout, fresh = false, ...options }: RunOptions = {}): Promise<BenchRun> {
		const out = path.join(this.dir, `site${++this.runs}`);
		const log: string[] = [];
		const report = await build({
			authorsFile: path.join(this.dir, 'authors.md'),
			picksFile: path.join(this.dir, 'picks.md'),
			versionsFile: this.versions,
			out,
			previous: fresh ? undefined : this.last,
			today: '2026-06-01',
			log: line => log.push(line),
			chrome: new Chrome({ building, timeout }),
			...options,
		});
		this.last = out;
		return { ...report, out, log };
	}
}

export const idsOf = ({ entries }: Report): string[] => entries.map(entry => entry.id);

export const entryOf = ({ entries }: Report, id: string): Entry => present(entries.find(entry => entry.id === id), id);

export const whyRefused = ({ refused }: Report, id: string): string | undefined => refused.find(refusal => refusal.id === id)?.why;
