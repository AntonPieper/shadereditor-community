#!/usr/bin/env node
// node build/cli.ts [options]: builds the site. See BUILD.md.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { build, type Report } from './build.ts';
import { messageOf } from './text.ts';

const HELP = `usage: node build/cli.ts [options]

  --authors file     the list of authors (default authors.md)
  --picks file       the hand-picked page (default picks.md)
  --hidden file      the shaders that are taken off (default hidden.md)
  --versions file    what was last good, read and written (default versions.json)
  --out folder       the site that comes out (default site); it is emptied first, and refused when it is
                     not empty and not a site of this build
  --today day        the day (YYYY-MM-DD, UTC) that "since" and "changed" are (default: today)
  --previous folder  the site as it was: authors whose commit is the same are taken over from it, and
                     a shader that is refused now keeps its last good version from it
  --at-most n        draw at most n shaders in this run; the rest keep their last good version or wait
  --turn n           start at the n-th author, counted round the list (default 0); the site lists them as ever
  --only file        build only the authors on the lines of this file (lines of authors.md), and write
                     neither versions nor a complete site: for a proposed change to the list
  --result file      write what was listed and refused as JSON, for the replies to issues
  --summary file     write what happened as Markdown (a pull request's job summary)
  --repository url   the https address of this list's own repository, which the page links to
  --report url       the https address where a shader is reported, with {id} in place of its id
  --work folder      where the repositories are cloned (default: a temporary folder)`;

function readOptions() {
	const { values } = parseArgs({
		options: {
			help: { type: 'boolean', short: 'h' },
			authors: { type: 'string', default: 'authors.md' },
			picks: { type: 'string', default: 'picks.md' },
			hidden: { type: 'string', default: 'hidden.md' },
			versions: { type: 'string', default: 'versions.json' },
			out: { type: 'string', default: 'site' },
			today: { type: 'string' },
			previous: { type: 'string' },
			'at-most': { type: 'string' },
			turn: { type: 'string' },
			only: { type: 'string' },
			summary: { type: 'string' },
			result: { type: 'string' },
			repository: { type: 'string' },
			report: { type: 'string' },
			work: { type: 'string' },
		},
	});
	const { 'at-most': most, turn: first, ...options } = values;
	const atMost = most === undefined ? undefined : Number(most);
	if (atMost !== undefined && !(atMost >= 0)) throw new Error('--at-most takes a number');
	const turn = first === undefined ? undefined : Number(first);
	if (turn !== undefined && !(Number.isSafeInteger(turn) && turn >= 0)) throw new Error('--turn takes a whole number');
	return { ...options, atMost, turn };
}

const shadersOf = (author: string, { entries }: Report): number => entries.filter(entry => entry.author === author).length;

/** What happened, as Markdown. */
function summarize(report: Report, picturesIn: string | null): string {
	const { entries, libraries, drawn, reused, deferred, authors, problems, notes, leftOut, forgotten, bare, ownPictures, refused } = report;
	const lines = ['## Community shaders', '', `${entries.length} shaders listed; ${drawn} drawn, ${reused} taken over, ${deferred} waiting.`, ...libraries.length ? [`Libraries: ${libraries.map(({ id, version }) => `${id}@${version}`).join(', ')}.`] : [], ''];
	for (const [name, status] of Object.entries(authors)) lines.push(`- **${name}**: ${status}, ${shadersOf(name, report)} shaders`);
	if (problems.length) lines.push('', '### Problems', '', ...problems.map(({ who, why }) => `- ${who}: ${why}`));
	if (notes.length) lines.push('', '### Not in a folder of Explore', '', ...notes.map(({ who, why }) => `- ${who}: ${why}`));
	if (forgotten.length) lines.push('', '### Older versions no longer kept', '', ...forgotten.map(({ id, why }) => `- \`${id}\`: ${why}`));
	if (bare.length) lines.push('', '### Libraries without a picture', '', ...bare.map(({ id, why }) => `- \`${id}\`: ${why}`));
	if (leftOut.length) lines.push('', '### Left out of a ZIP', '', ...leftOut.map(({ who, why }) => `- ${who}: ${why}`));
	if (ownPictures.length) lines.push('', '### Shown with the picture of its author', '', ...ownPictures.map(({ who, why }) => `- ${who}: ${why}`));
	if (refused.length) lines.push('', '### Refused', '', ...refused.map(({ id, why }) => `- \`${id}\`: ${why}`));
	if (picturesIn) lines.push('', `The pictures are in \`${picturesIn}/pictures\`.`);
	return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
	const options = readOptions();
	if (options.help) {
		console.log(HELP);
		return;
	}
	const { authors, picks, hidden, versions, out, today, previous, atMost, turn, summary, repository, work } = options;
	const only = options.only === undefined ? undefined : fs.readFileSync(options.only, 'utf8');
	const result = await build({
		authorsFile: authors, picksFile: picks, hiddenFile: hidden, versionsFile: versions, out, today, previous, atMost, turn, only, repository, reportAt: options.report, work,
		log: line => console.log(line),
	});
	const isProposal = only !== undefined;
	if (options.result) {
		const { entries, libraries, refused, waiting, problems, unlisted, bare, authors, commits } = result;
		const listed = entries.map(({ id, name }) => ({ id, name }));
		fs.writeFileSync(options.result, JSON.stringify({ entries: listed, libraries: libraries.map(({ id, version }) => ({ id, version })), refused, waiting, problems, unlisted, bare, authors, commits }));
	}
	if (summary) fs.appendFileSync(summary, summarize(result, isProposal ? out : null));
	console.log(`${result.entries.length} shaders: ${result.drawn} drawn, ${result.reused} taken over, ${result.refused.length} refused, ${result.deferred} waiting`);
	// A proposed change fails when a changed line is not valid or its author gives no shader and no library; a refused one among good ones does not.
	const hasAuthorWithout = Object.keys(result.authors).some(name => !shadersOf(name, result) && !result.libraries.some(({ id }) => id.startsWith(`${name}/`)));
	if (isProposal && (result.problems.length || hasAuthorWithout)) process.exitCode = 1;
}

try {
	await main();
} catch (thrown) {
	console.error(messageOf(thrown));
	process.exitCode = 1;
}
