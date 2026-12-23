#!/usr/bin/env node
// The steps of a run for the issues that wait (join.ts); the workflow gets the issues and posts.
//   node build/issue.ts plan --issues issues.json --comments comments.json [--made commit --head commit]   writes authors.md, versions.json and requests.json
//   node build/issue.ts settle --result result.json --after versions.json   writes authors.md: what the build gave no shader goes
//   node build/issue.ts reply --comments comments.json --site address [--result result.json] [--after versions.json] [--broke]
//     writes replies/<number>.md, and <number>.id with the comment it replaces, if there is one
//   node build/issue.ts empty --issue issue.json --reply replies/<number>.md   writes body.md, the issue's text with its box emptied, when that is to be done
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { commentOn, ownComments, stampIn, type Comment, type Outcome } from './comment.ts';
import { awayIds, readHidden } from './hidden.ts';
import { emptied, plan, settle, unasked, type Issue, type Request, type Result } from './join.ts';
import { formatVersions, readVersions } from './versions.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		issues: { type: 'string', default: 'issues.json' },
		issue: { type: 'string', default: 'issue.json' },
		comments: { type: 'string', default: 'comments.json' },
		reply: { type: 'string' },
		hidden: { type: 'string', default: 'hidden.md' },
		authors: { type: 'string', default: 'authors.md' },
		requests: { type: 'string', default: 'requests.json' },
		versions: { type: 'string', default: 'versions.json' },
		after: { type: 'string' },
		result: { type: 'string', default: 'result.json' },
		broke: { type: 'boolean' },
		site: { type: 'string' },
		out: { type: 'string', default: 'replies' },
		made: { type: 'string' },
		head: { type: 'string' },
	},
});
const [step] = positionals;
const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;
const versions = readVersions(values.versions);
const hidden = awayIds(readHidden(values.hidden), versions.moved);
/** The answers of `gh api --paginate --slurp`, a list for each page. */
const readOwn = (): ReturnType<typeof ownComments> => ownComments(readJson<Comment[][]>(values.comments).flat());

if (step === 'plan') {
	const found = plan(readJson<Issue[]>(values.issues), readOwn(), fs.readFileSync(values.authors, 'utf8'), versions, undefined, hidden);
	fs.writeFileSync(values.versions, formatVersions(versions));
	const isListChanged = found.authors !== fs.readFileSync(values.authors, 'utf8').replace(/\n*$/, '\n');
	if (isListChanged) fs.writeFileSync(values.authors, found.authors);
	fs.writeFileSync(values.requests, JSON.stringify(found.requests));
	// The published site was made from another commit than main is at: whatever it lacks, this run brings.
	console.log(`build=${found.build || values.made !== values.head}`);
} else if (step === 'settle') {
	const requests = readJson<Request[]>(values.requests);
	fs.writeFileSync(values.authors, settle(fs.readFileSync(values.authors, 'utf8'), requests, readJson<Result>(values.result), readVersions(values.after)));
} else if (step === 'reply') {
	const result = fs.existsSync(values.result) ? readJson<Result>(values.result) : null;
	const { site, broke: hasBroken = false } = values;
	if (!site) throw new Error('reply needs --site');
	const comments = readOwn();
	const requests = readJson<Request[]>(values.requests);
	if (result && !hasBroken) requests.push(...unasked(fs.readFileSync(values.authors, 'utf8'), requests, result, comments));
	const outcome: Outcome = { result, hasBroken, before: versions, after: readVersions(values.after), hidden, site, at: new Date().toISOString() };
	fs.mkdirSync(values.out, { recursive: true });
	for (const request of requests) {
		const comment = comments.get(request.number);
		// A newer request was answered meanwhile: this is an old run, run again.
		if (comment && comment.stamp > request.stamp) continue;
		if (!Number.isSafeInteger(request.number)) throw new Error('an issue has a number');
		const file = path.join(values.out, `${request.number}`);
		fs.writeFileSync(`${file}.md`, commentOn(request, outcome, comment?.list ?? null));
		if (comment) fs.writeFileSync(`${file}.id`, `${comment.id}`);
	}
} else if (step === 'empty') {
	const { data } = readJson<{ data: { repository: { issue: Issue } } }>(values.issue);
	const body = emptied(data.repository.issue, stampIn(fs.readFileSync(values.reply ?? '', 'utf8')));
	if (body !== null) fs.writeFileSync('body.md', body);
} else {
	throw new Error('plan, settle, reply or empty');
}
