#!/usr/bin/env node
// The three steps of a run for the issues that wait (join.ts); the workflow gets the issues and posts.
//   node build/issue.ts plan --issues issues.json [--made commit --head commit]   writes authors.md and requests.json
//   node build/issue.ts settle --result result.json --after versions.json   writes authors.md: what the build gave no shader goes
//   node build/issue.ts reply --site address [--result result.json] [--after versions.json] [--broke]   writes replies/<number>.md
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BROKE, BROKE_CLOSED, BROKE_LATE, marked, plan, replyTo, settle, type Issue, type Request, type Result } from './join.ts';
import { readVersions } from './versions.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		issues: { type: 'string' },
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

if (step === 'plan') {
	const found = plan(readJson<Issue[]>(values.issues ?? 'issues.json'), fs.readFileSync(values.authors, 'utf8'), versions);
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
	const { site } = values;
	if (!site) throw new Error('reply needs --site');
	fs.mkdirSync(values.out, { recursive: true });
	for (const request of readJson<Request[]>(values.requests)) {
		const built = request.reply === undefined;
		const broke = request.closed ? BROKE_CLOSED : result ? BROKE_LATE : BROKE;
		const reply = !built ? request.reply as string : values.broke || !result ? broke : replyTo(request, result, versions, readVersions(values.after), site);
		if (!Number.isSafeInteger(request.number)) throw new Error('an issue has a number');
		fs.writeFileSync(path.join(values.out, `${request.number}.md`), marked(reply, request.stamp));
	}
} else {
	throw new Error('plan, settle or reply');
}
