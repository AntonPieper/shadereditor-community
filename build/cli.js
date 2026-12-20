#!/usr/bin/env node
'use strict';
// node build/cli.js [options]: builds the site. See README.md.
const fs = require('fs');
const path = require('path');
const { build } = require('./build');

const HELP = `usage: node build/cli.js [options]

  --authors file     the list of authors (default authors.md)
  --picks file       the hand-picked page (default picks.md)
  --versions file    what was last good, read and written (default versions.json)
  --out folder       the site that comes out (default site); it is emptied first, and refused when it is
                     not empty and not a site of this build
  --today day       the day (YYYY-MM-DD, UTC) that "since" and "changed" are (default: today)
  --previous folder  the site as it was: authors whose commit is the same are taken over from it, and
                     a shader that is refused now keeps its last good version from it
  --talk address     the likes and comments (the talk.json of shadereditor-community-talk): an https address
                     or a file. Without it, or when it cannot be read, the counts stay as they were
  --at-most n        draw at most n shaders in this run; the rest keep their last good version or wait
  --only file        build only the authors on the lines of this file (lines of authors.md), and write
                     neither versions nor a complete site: for a proposed change to the list
  --summary file     write what happened as Markdown (a pull request's job summary)
  --repository url   the https address of this list's own repository, which the page links to
  --work folder      where the repositories are cloned (default: a temporary folder)`;

function args(argv) {
	const o = { authors: 'authors.md', picks: 'picks.md', versions: 'versions.json', out: 'site' };
	for (let i = 0; i < argv.length; i++) {
		const k = argv[i];
		if (k === '-h' || k === '--help') { console.log(HELP); process.exit(0); }
		const v = argv[++i];
		if (v === undefined) throw new Error(`${k} needs a value`);
		if (['--authors', '--picks', '--versions', '--out', '--previous', '--only', '--summary', '--work', '--today', '--repository', '--talk'].includes(k)) o[k.slice(2)] = v;
		else if (k === '--at-most') { o.atMost = Number(v); if (!(o.atMost >= 0)) throw new Error('--at-most takes a number'); }
		else throw new Error(`unknown option ${k}`);
	}
	return o;
}

function summary(report, opts) {
	const lines = [`## Community shaders`, '', `${report.entries.length} shaders listed; ${report.drawn} drawn, ${report.reused} taken over, ${report.deferred} waiting.`, ''];
	for (const [name, status] of Object.entries(report.authors)) lines.push(`- **${name}**: ${status}, ${report.entries.filter(e => e.author === name).length} shaders`);
	if (report.problems.length) { lines.push('', '### Problems', ''); for (const p of report.problems) lines.push(`- ${p.who}: ${p.why}`); }
	if (report.refused.length) { lines.push('', '### Refused', ''); for (const r of report.refused) lines.push(`- \`${r.id}\`: ${r.why}`); }
	if (opts.only !== undefined) { lines.push('', `The pictures are in \`${opts.out}/pictures\`.`); }
	return lines.join('\n') + '\n';
}

(async () => {
	const o = args(process.argv.slice(2));
	const report = await build({
		authorsFile: o.authors, picksFile: o.picks, versionsFile: o.versions, out: o.out, previous: o.previous, today: o.today,
		atMost: o.atMost, only: o.only !== undefined ? fs.readFileSync(o.only, 'utf8') : undefined, work: o.work, repository: o.repository, talk: o.talk, log: m => console.log(m),
	});
	if (o.summary) fs.appendFileSync(o.summary, summary(report, o));
	console.log(`${report.entries.length} shaders: ${report.drawn} drawn, ${report.reused} taken over, ${report.refused.length} refused, ${report.deferred} waiting`);
	// A proposed change fails when a changed line is not valid or its author gives no shader; a refused shader among good ones does not.
	if (o.only !== undefined && (report.problems.length || Object.keys(report.authors).some(n => !report.entries.some(e => e.author === n)))) process.exit(1);
})().catch(e => { console.error(e.message); process.exit(1); });
