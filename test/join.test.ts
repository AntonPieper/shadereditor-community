// Joining by an issue (build/join.ts, build/issue.ts): saved events, local repositories in GitHub's place,
// and the three steps of a run around the build, as the workflow takes them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { build } from '../build/build.ts';
import { Chrome } from '../build/chrome.ts';
import { addressIn, plan, type Issue } from '../build/join.ts';
import { emptyVersions, readVersions } from '../build/versions.ts';
import { good, MIT, png, present, readme, skip, tmp, World, type Files } from './helpers.ts';

/** The repositories of the tests stand at GitHub. */
function github(): World {
	const world = new World();
	process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/';
	return world;
}

const BOX = '- [ ] Changed something? Tap this box. Ticked or not makes no difference.';
const at = (second: number): string => `2026-12-23T10:00:${String(second).padStart(2, '0')}Z`;

/** An issue as the query gives it, opened by `login` for its repository `name`. */
function issue(number: number, login: string, { name = 'shaders', body = `https://github.com/${login}/${name}\n\n${BOX}\n`, ...more }: Partial<Issue> & { name?: string } = {}): Issue {
	return { number, title: `Add ${login}/${name}`, body, state: 'OPEN', createdAt: at(number), lastEditedAt: null, closedAt: null, author: { login }, timelineItems: { nodes: [] }, comments: { nodes: [] }, ...more };
}

const shaders = (items: [string, string][], files: Files = {}): Files => ({
	LICENSE: MIT,
	'README.md': readme([['First steps', items.map(([name, file]) => [name, file, 'A sentence'])]]),
	...files,
});

const tmpFile = (dir: string, name: string): string => path.join(dir, name);

/** The list's repository on this computer. A run takes the steps of the workflow, and its replies stay on the issues. */
class List {
	readonly dir = tmp('community-list-');
	private runs = 0;
	private site: string | undefined;
	readonly issues: Issue[] = [];

	constructor(authors = '# Authors\n') {
		fs.writeFileSync(tmpFile(this.dir, 'authors.md'), authors);
	}

	get authors(): string {
		return fs.readFileSync(tmpFile(this.dir, 'authors.md'), 'utf8');
	}

	ids(): string[] {
		return Object.keys(readVersions(tmpFile(this.dir, 'versions.json')).shaders).sort();
	}

	private step(cwd: string, ...args: string[]): string {
		return execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'build', 'issue.ts'), ...args], { cwd, encoding: 'utf8', env: process.env });
	}

	/** The replies by issue number, without their mark. */
	async run({ broke = false } = {}): Promise<Record<number, string>> {
		const run = tmp('community-run-');
		const file = (name: string): string => tmpFile(run, name);
		for (const name of ['authors.md', 'versions.json']) if (fs.existsSync(tmpFile(this.dir, name))) fs.copyFileSync(tmpFile(this.dir, name), file(name));
		fs.writeFileSync(file('issues.json'), JSON.stringify(this.issues));
		const isBuilt = this.step(run, 'plan', '--issues', 'issues.json').trim() === 'build=true';
		const results: string[] = [];
		if (isBuilt && !broke) {
			const out = tmpFile(this.dir, `site${++this.runs}`);
			fs.copyFileSync(tmpFile(this.dir, 'authors.md'), file('old.md'));
			if (fs.existsSync(tmpFile(this.dir, 'versions.json'))) fs.copyFileSync(tmpFile(this.dir, 'versions.json'), file('after.json'));
			const report = await build({ authorsFile: file('authors.md'), versionsFile: file('after.json'), out, previous: this.site, today: '2026-06-01', chrome: new Chrome() });
			this.site = out;
			fs.writeFileSync(file('result.json'), JSON.stringify(report));
			fs.copyFileSync(file('authors.md'), file('planned.md'));
			this.step(run, 'settle', '--after', 'after.json');
			fs.copyFileSync(file('authors.md'), tmpFile(this.dir, 'authors.md'));
			fs.copyFileSync(file('after.json'), tmpFile(this.dir, 'versions.json'));
			results.push('--result', 'result.json', '--after', 'after.json');
			// The reply reads versions.json as it was before the build.
		}
		this.step(run, 'reply', ...results, ...broke ? ['--broke'] : []);
		const replies: Record<number, string> = {};
		for (const name of fs.readdirSync(file('replies'))) {
			const number = Number.parseInt(name);
			const body = fs.readFileSync(file(`replies/${name}`), 'utf8');
			present(this.issues.find(one => one.number === number)).comments.nodes.push({ body, author: { __typename: 'Bot', login: 'github-actions' } });
			replies[number] = body.replace(/\n\n<!-- checked .* -->\n$/, '');
		}
		return replies;
	}
}

test('the address of an issue: a repository at github.com that its author owns', () => {
	const given = (body: string, login = 'anna') => addressIn(body, login);
	assert.deepEqual(given(`https://github.com/Anna/shaders/\n\n${BOX}`), { address: 'https://github.com/Anna/shaders' });
	assert.deepEqual(given('### Repository\r\n\r\n<https://github.com/anna/shaders/tree/main/glsl>\r\n'), { address: 'https://github.com/anna/shaders/tree/main/glsl' });
	const refused = [
		'', 'Hello', 'http://github.com/anna/shaders', 'git@github.com:anna/shaders.git', 'see https://github.com/anna/shaders',
		'https://github.com/anna', 'https://github.com/bob/shaders', 'https://github.com/anna-b/shaders', 'https://github.com.evil.test/anna/shaders',
		'https://github.com@evil.test/anna/shaders', 'https://a:b@github.com/anna/shaders', 'https://github.com:8443/anna/shaders',
		'https://codeberg.org/anna/shaders', 'https://github.com/anna/../bob/shaders', 'https://github.com/anna/%2e%2e/bob', 'https://github.com/anna/x$(reboot)`id`|y',
		'--upload-pack=touch /tmp/x', 'file:///etc/passwd',
	];
	for (const body of refused) assert.ok('problem' in given(body), body);
});

test('what waits: new and edited requests; not answered ones, other issues or a stranger\'s mark', () => {
	const branches = () => ['main'];
	const waiting = (issues: Issue[]) => plan(issues, '', emptyVersions(), branches).requests.map(request => request.number);
	const mark = (login: string, type: string, second: number) => ({ nodes: [{ body: `x\n\n<!-- checked ${at(second)} -->`, author: { __typename: type, login } }] });
	const other = issue(1, 'bob', { title: 'Report: anna/Rain', body: 'https://github.com/bob/x' });
	assert.deepEqual(waiting([other]), []);
	const body = `https://github.com/bob/x\n\n${BOX}`;
	const answered = issue(2, 'carl', { body, comments: mark('github-actions', 'Bot', 2) });
	assert.deepEqual(waiting([answered]), []);
	assert.deepEqual(waiting([{ ...answered, lastEditedAt: at(30) }]), [2]);
	assert.deepEqual(waiting([{ ...answered, timelineItems: { nodes: [{ createdAt: at(30) }] } }]), [2]);
	assert.deepEqual(waiting([issue(2, 'carl', { body, comments: mark('mallory', 'User', 50) })]), [2]);
	assert.deepEqual(waiting([issue(2, 'carl', { body, comments: mark('github-actions', 'User', 50) })]), [2]);
	// Closed, and nothing of it in the list: nothing to say.
	assert.deepEqual(waiting([issue(3, 'dora', { state: 'CLOSED', closedAt: at(40) })]), []);
});

test('accepted, unchanged, updated, refused, closed and reopened', { skip }, async () => {
	const world = github();
	const two: [string, string][] = [['Sunset drive', 'Sunset.frag'], ['Rain', 'Rain.frag']];
	const first = world.commit('anna/shaders', shaders(two, { 'Sunset.frag': good(1), 'Rain.frag': good(2), 'Fog.frag': good(3) })).slice(0, 7);
	const list = new List();
	list.issues.push(issue(1, 'anna'));

	assert.deepEqual(await list.run(), {
		1: `**In the list:** Sunset drive, Rain (commit \`${first}\`).\n\n**Not in the list:** Fog.frag. Your README has no line for it.\n\nClose this issue to take them off, reopen it to bring them back.`,
	});
	assert.equal(list.authors, '# Authors\n- [anna](https://github.com/anna/shaders) #1\n');
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);
	assert.deepEqual(await list.run(), {}, 'nothing waits');

	present(list.issues[0]).lastEditedAt = at(10);
	assert.deepEqual(await list.run(), { 1: `**Unchanged:** commit \`${first}\` was checked before.` });

	const second = world.commit('anna/shaders', { 'Sunset.frag': good(4), 'Fog.frag': null }).slice(0, 7);
	present(list.issues[0]).lastEditedAt = at(11);
	assert.deepEqual(await list.run(), { 1: `**Updated:** Sunset drive (commit \`${second}\`). Rain is unchanged.` });

	const third = world.commit('anna/shaders', { 'Sunset.frag': 'void main() { nonsense }\n' }).slice(0, 7);
	present(list.issues[0]).lastEditedAt = at(12);
	const refused = present((await list.run())[1]);
	assert.ok(refused.startsWith(`**Not updated:** Sunset drive (commit \`${third}\`).\n\ndoes not compile: Sunset.frag`), refused);
	assert.ok(refused.endsWith(`The list keeps the version from \`${second}\`. Upload the fix, then tap the box above.`), refused);
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);

	Object.assign(present(list.issues[0]), { state: 'CLOSED', closedAt: at(13) });
	assert.deepEqual(await list.run(), { 1: '**Off the list:** Rain, Sunset.\n\nReopen this issue to bring them back.' });
	assert.equal(list.authors, '# Authors\n');
	assert.deepEqual(list.ids(), []);

	world.commit('anna/shaders', { 'Sunset.frag': good(4) });
	Object.assign(present(list.issues[0]), { state: 'OPEN', closedAt: null, timelineItems: { nodes: [{ createdAt: at(14) }] } });
	assert.match(present((await list.run())[1]), /^\*\*In the list:\*\* Sunset drive, Rain /);
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);

	// A broken run says so, and the box tries again.
	present(list.issues[0]).lastEditedAt = at(15);
	world.commit('anna/shaders', { 'Rain.frag': good(6) });
	assert.match(present((await list.run({ broke: true }))[1]), /^\*\*Something went wrong\*\*/);
	assert.deepEqual(await list.run(), {});
});

test('two at once: not the owner, no licence, not there, and a repository full of other things', { skip }, async () => {
	const world = github();
	world.commit('bob/shaders', { 'README.md': readme([['All', [['Good', 'Good.frag']]]]), 'Good.frag': good(1) });
	// Megabytes that no line names, and a "shader" that is none.
	world.commit('carl/shaders', shaders([['Good', 'Good.frag'], ['@anna <b> `x`', 'Blob.frag']], { 'Good.frag': good(1), 'Blob.frag': Buffer.alloc(6 << 20, 0xff), 'video.bin': Buffer.alloc(32 << 20, 1), 'pic.png': png() }));
	const list = new List('# Authors\n- [dora](https://codeberg.org/dora/x)\n');
	list.issues.push(
		issue(1, 'bob'),
		issue(2, 'carl'),
		issue(3, 'mallory', { body: `https://github.com/carl/shaders\n\n${BOX}` }),
		issue(4, 'erin'),
	);
	// dora's host is none of this computer's: their line stays, and the run goes on.
	const replies = await list.run();
	assert.deepEqual(Object.keys(replies), ['1', '2', '3', '4']);
	assert.match(present(replies[1]), /^\*\*Not in the list:\*\* Good \(commit `\w{7}`\)\.\n\nno licence: .*\n\nUpload the fix, then tap the box above\.$/);
	assert.match(present(replies[2]), /^\*\*In the list:\*\* Good \(commit/);
	assert.match(present(replies[2]), /\*\*Not in the list:\*\* Blob \(commit/);
	assert.doesNotMatch(present(replies[2]), /@anna|<b>/);
	assert.match(present(replies[3]), /not yours/);
	assert.equal(replies[4], '**Not in the list:** The repository cannot be reached. Is it public?\n\nChange this issue to try again.');
	assert.equal(list.authors, '# Authors\n- [dora](https://codeberg.org/dora/x)\n- [carl](https://github.com/carl/shaders) #2\n');
	assert.deepEqual(list.ids(), ['carl/Good']);
});

test('a listed author\'s issue takes the line over under its name; a second repository is refused; a bad new address keeps the old one', { skip }, async () => {
	const world = github();
	world.commit('anna/shaders', shaders([['Good', 'Good.frag']], { 'Good.frag': good(1) }));
	world.commit('anna/more', shaders([['Other', 'Other.frag']], { 'Other.frag': good(2) }));
	world.commit('anna/empty', { LICENSE: MIT });
	const list = new List('# Authors\n- [painter](https://github.com/Anna/shaders)\n');
	list.issues.push(issue(5, 'anna'));
	assert.match(present((await list.run())[5]), /^\*\*In the list:\*\* Good /);
	assert.equal(list.authors, '# Authors\n- [painter](https://github.com/anna/shaders) #5\n');

	list.issues.push(issue(6, 'anna', { name: 'more' }), issue(7, 'painter', { name: 'x' }));
	const replies = await list.run();
	assert.match(present(replies[6]), /^\*\*In the list:\*\* Other /);
	assert.match(present(replies[7]), /name of your account is taken/);
	list.issues.push(issue(8, 'anna', { name: 'empty' }));
	assert.match(present((await list.run())[8]), /one repository for each account, and yours is https:\/\/github\.com\/anna\/more/);

	const moved = present(list.issues[0]);
	moved.body = `https://github.com/anna/empty\n\n${BOX}`;
	moved.lastEditedAt = at(20);
	const reply = present((await list.run())[5]);
	assert.match(reply, /^\*\*Not updated:\*\* there is no README\.md/);
	assert.match(list.authors, /\[painter\]\(https:\/\/github\.com\/anna\/shaders\) #5/);
	assert.ok(list.ids().includes('painter/Good'));
});
