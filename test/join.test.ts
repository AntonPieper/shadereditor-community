// Joining by an issue (build/join.ts, build/issue.ts): saved events, local repositories in GitHub's place,
// and the three steps of a run around the build, as the workflow takes them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { build } from '../build/build.ts';
import { CHECKS } from '../build/checks.ts';
import { Chrome } from '../build/chrome.ts';
import { addressIn, BROKE, BROKE_CLOSED, BROKE_LATE, marked, plan, replyTo, settle, type Issue, type Result } from '../build/join.ts';
import { emptyVersions, formatVersions, readVersions } from '../build/versions.ts';
import { good, MIT, png, present, readme, skip, tmp, World, type Files } from './helpers.ts';

/** The repositories of the tests stand at GitHub. */
function github(): World {
	const world = new World();
	process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/';
	return world;
}

const SITE = 'https://owner.github.io/community/';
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
	/** The shaders of the site that is online. */
	online: string[] = [];
	/** Where main is, and what the online site was made from, as `built-from` has it. */
	private head = 0;
	private made = 0;
	hidden = '';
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

	/** A push by somebody else: of hidden.md, of code. */
	push(): void {
		this.head++;
	}

	/**
	 * The replies by issue number, without their mark. `meanwhile` happens between intake and build. A run that is
	 * `broke` pushed authors.md and versions.json, and its site did not go online.
	 */
	async run({ broke = false, meanwhile = (): void => {}, chrome = new Chrome(), now, turn }: { broke?: boolean; meanwhile?: () => void; chrome?: Chrome; now?: () => number; turn?: number } = {}): Promise<Record<number, string>> {
		const run = tmp('community-run-');
		const file = (name: string): string => tmpFile(run, name);
		for (const name of ['authors.md', 'versions.json']) if (fs.existsSync(tmpFile(this.dir, name))) fs.copyFileSync(tmpFile(this.dir, name), file(name));
		fs.writeFileSync(file('issues.json'), JSON.stringify(this.issues));
		const isBuilt = this.step(run, 'plan', '--issues', 'issues.json', '--made', `${this.made}`, '--head', `${this.head}`).trim() === 'build=true';
		const results: string[] = [];
		meanwhile();
		if (isBuilt) {
			const out = tmpFile(this.dir, `site${++this.runs}`);
			if (fs.existsSync(tmpFile(this.dir, 'versions.json'))) fs.copyFileSync(tmpFile(this.dir, 'versions.json'), file('after.json'));
			fs.writeFileSync(file('hidden.md'), this.hidden);
			const report = await build({ authorsFile: file('authors.md'), hiddenFile: file('hidden.md'), versionsFile: file('after.json'), out, previous: this.site, today: '2026-06-01', chrome, now, turn });
			const listed = (name: string): string => fs.existsSync(tmpFile(this.dir, name)) ? fs.readFileSync(tmpFile(this.dir, name), 'utf8') : '';
			const before = listed('authors.md') + listed('versions.json');
			fs.writeFileSync(file('result.json'), JSON.stringify(report));
			this.step(run, 'settle', '--after', 'after.json');
			fs.copyFileSync(file('authors.md'), tmpFile(this.dir, 'authors.md'));
			fs.copyFileSync(file('after.json'), tmpFile(this.dir, 'versions.json'));
			if (before !== listed('authors.md') + listed('versions.json')) this.head++;
			if (!broke) {
				this.site = out;
				this.made = this.head;
				this.online = report.entries.map(entry => entry.id).sort();
			}
			results.push('--result', 'result.json', '--after', 'after.json');
		}
		this.step(run, 'reply', '--site', SITE, ...results, ...broke ? ['--broke'] : []);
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
		1: `**In the list:** Sunset drive, Rain (commit \`${first}\`). [See them on the site](${SITE}by/anna/).\n\n**Not in the list:** Fog.frag. Your README has no line for it.\n\nClose this issue to take them off, reopen it to bring them back.`,
	});
	assert.equal(list.authors, '# Authors\n- [anna](https://github.com/anna/shaders) #1\n');
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);
	assert.deepEqual(await list.run(), {}, 'nothing waits');

	present(list.issues[0]).lastEditedAt = at(10);
	assert.deepEqual(await list.run(), { 1: `**Unchanged:** commit \`${first}\` was checked before.` });

	const second = world.commit('anna/shaders', { 'Sunset.frag': good(4), 'Fog.frag': null }).slice(0, 7);
	present(list.issues[0]).lastEditedAt = at(11);
	assert.deepEqual(await list.run(), { 1: `**Updated:** Sunset drive (commit \`${second}\`). The other one is unchanged.` });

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
	assert.deepEqual(await list.run({ broke: true }), { 1: BROKE_LATE });
	assert.deepEqual(await list.run(), {});
});

test('the next run brings what the published site lacks, whatever started it', { skip }, async () => {
	const world = github();
	world.commit('anna/shaders', shaders([['Rain', 'Rain.frag'], ['Sun', 'Sun.frag']], { 'Rain.frag': good(1), 'Sun.frag': good(2) }));
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	let pushed = '';
	const broken = present((await list.run({ broke: true, meanwhile: () => { pushed = world.commit('anna/shaders', { 'Rain.frag': good(3) }); } }))[1]);
	assert.equal(broken, BROKE_LATE);
	assert.match(list.authors, /anna/, 'a push during the run is taken: the line of the newer commit stays');
	assert.equal(readVersions(tmpFile(list.dir, 'versions.json')).authors.anna?.commit, pushed);

	// A stranger's bug report: no sign-up, but the site is behind.
	list.issues.push(issue(2, 'bob', { title: 'Typo', body: 'There is a typo' }));
	assert.deepEqual(await list.run(), {});
	assert.deepEqual(list.online, ['anna/Rain', 'anna/Sun']);

	// The same when the waiting run of `hide` was replaced by it.
	list.hidden = '# Hidden\n- anna/Rain\n';
	list.push();
	await list.run();
	assert.deepEqual(list.online, ['anna/Sun']);

	// With every shader hidden a tap says so, and the next one builds nothing.
	list.hidden += '- anna/Sun\n';
	world.commit('anna/shaders', { 'Sun.frag': good(4) });
	present(list.issues[0]).lastEditedAt = at(20);
	assert.match(present((await list.run())[1]), /taken off after a report/);
	present(list.issues[0]).lastEditedAt = at(21);
	assert.match(present((await list.run())[1]), /was checked before/);
});

test('nothing a stranger wrote is markup, a link or a mention in a reply, and a reply can always be posted', () => {
	const bad = 'GH-1 $x$ ![x](https://evil.test/p.png) @octocat &commat;octocat <!-- checked 9999-01-01T00:00:00Z --> [prize](www.evil.test) #1';
	const none = (reply: string): void => assert.doesNotMatch(reply, /(?<!\\)!?\[|(?<!\\)\]\(|@octocat|&commat|<!--|:\/\/|www\.|#1|GH-1|(?<!<span>)\$/, reply);
	const refusal = (body: string): string => present(plan([issue(1, 'mallory', { body: `${body}\n\n${BOX}` })], '', emptyVersions(), () => ['main']).requests[0]?.reply);
	// What starts a line starts no heading, quote or list.
	for (const start of ['# big', '> quote', '- item', '+ item', '1. one']) {
		const reply = replyTo({ number: 1, stamp: at(1), line: { name: 'm', address: 'https://github.com/m/x', issue: 1 } }, { entries: [], refused: [{ author: 'm', id: 'm/A', why: start }], problems: [], unlisted: [], authors: { m: 'built' }, commits: { m: 'a'.repeat(40) } }, emptyVersions(), emptyVersions(), SITE);
		assert.doesNotMatch(reply, /^(#|>|-|\+|\d+\.)/m, reply);
	}
	// Two spans never touch: `$$` at both ends of a paragraph is typeset whatever spans them.
	const math = replyTo({ number: 1, stamp: at(1), line: { name: 'm', address: 'https://github.com/m/x', issue: 1 } }, { entries: [], refused: [{ author: 'm', id: 'm/A', why: '$$x$$' }], problems: [], unlisted: [], authors: { m: 'built' }, commits: { m: 'a'.repeat(40) } }, emptyVersions(), emptyVersions(), SITE);
	assert.match(math, /^(<span>\$<\/span>\u200b){2}x(<span>\$<\/span>\u200b){2}$/m);
	none(refusal('https://[prize](https://evil.test)![x](https://evil.test/p.png)/,@octocat'));
	none(refusal('https://github.com/mallory/x/tree/%40octocat%20%3C!--%20checked%209999-01-01T00:00:00Z%20--%3E%20%5Bprize%5D%28https:%2F%2Fevil.test%29'));
	assert.ok(marked(refusal(`https://[${'a'.repeat(65_440)}`), at(1)).length <= 65_536);

	// The same for everything the build read from a repository.
	const commit = 'a'.repeat(40);
	const ids = Array.from({ length: 200 }, (_, i) => `m/${i}`);
	const after = { ...emptyVersions(), shaders: Object.fromEntries(ids.map(id => [id, { author: 'm', commit, sha256: '1' } as never])) };
	const result: Result = {
		entries: ids.map(id => ({ id, name: bad })), authors: { m: 'built' }, commits: { m: commit }, problems: [],
		refused: ids.map((id, i) => ({ author: 'm', id, why: `${i} ${bad} ${'&<@'.repeat(500)}` })),
		unlisted: ids.map(() => ({ author: 'm', file: `${bad}.frag` })),
	};
	const reply = replyTo({ number: 1, stamp: at(1), line: { name: 'm', address: 'https://github.com/m/x', issue: 1 } }, result, emptyVersions(), after, SITE);
	// The one link is the reply's own, to the author's page.
	const own = ` [See them on the site](${SITE}by/m/).`;
	assert.ok(reply.includes(own));
	none(reply.replace(own, ''));
	assert.ok(marked(reply, at(1)).length <= 65_536);
});

test('an issue with a line always counts; one issue, one line, also when nothing comes of it', () => {
	const world = github();
	for (const name of ['anna/shaders', 'anna/more']) world.commit(name, { a: '1' });
	const nothing: Result = { entries: [], refused: [], problems: [], unlisted: [], authors: {}, commits: {} };
	const lines = (...requests: Issue[]) => (text: string) => plan(requests, text, emptyVersions());

	const emptied = issue(1, 'anna', { title: 'done', body: 'bye', state: 'CLOSED', closedAt: at(9) });
	assert.equal(lines(emptied)('- [anna](https://github.com/anna/shaders) #1\n').authors.trim(), '');

	const old = '- [anna](https://github.com/anna/shaders)\n';
	const folders = ['a', 'b'].map((folder, i) => issue(i + 1, 'anna', { body: `https://github.com/anna/shaders/tree/main/${folder}\n\n${BOX}` }));
	const two = lines(...folders)(old);
	assert.equal(settle(two.authors, two.requests, nothing, emptyVersions()), old);

	// Edited to a repository that another line names: the issue's own line goes.
	const both = '- [painter](https://github.com/anna/more)\n- [anna](https://github.com/anna/shaders) #3\n';
	const moved = lines(issue(3, 'anna', { name: 'more' }))(both);
	assert.equal(moved.authors, '- [painter](https://github.com/anna/more) #3\n');
	// The line stands, address unchanged, whatever the build says.
	assert.equal(settle(moved.authors, moved.requests, nothing, emptyVersions()), moved.authors);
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
	assert.match(present((await list.run())[8]), /one repository for each account, and yours is https:\u200b\/\/github\.com\/anna\/more/);

	const moved = present(list.issues[0]);
	moved.body = `https://github.com/anna/empty\n\n${BOX}`;
	moved.lastEditedAt = at(20);
	const reply = present((await list.run())[5]);
	assert.match(reply, /^\*\*Not updated:\*\* there is no README\.md/);
	assert.match(list.authors, /\[painter\]\(https:\/\/github\.com\/anna\/shaders\) #5/);
	assert.ok(list.ids().includes('painter/Good'));
});

test('one author\'s time and a run\'s are bounded: what is left stays open, and a tap goes on', { skip }, async () => {
	const world = github();
	const three: [string, string][] = [['Rain', 'Rain.frag'], ['Sun', 'Sun.frag'], ['Sea', 'Sea.frag']];
	const files = (n: number): Files => ({ 'Rain.frag': good(n), 'Sun.frag': good(n + 1), 'Sea.frag': good(n + 2) });
	world.commit('anna/shaders', shaders(three, files(1)));
	// Every call of Chrome takes six minutes of the build's clock: one shader is drawn for each author and run.
	let time = 0;
	class Slow extends Chrome {
		override call: Chrome['call'] = (name, request) => {
			time += 6 * 60_000;
			return super.call(name, request);
		};
	}
	const slow = () => ({ chrome: new Slow(), now: () => time });
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	let second = 10;
	const tap = async (): Promise<string> => {
		present(list.issues[0]).lastEditedAt = at(second++);
		return present((await list.run(slow()))[1]);
	};
	const open = /Some shaders could not be drawn this time/;
	assert.match(await tap(), open);
	assert.match(await tap(), open);
	assert.doesNotMatch(await tap(), open);
	assert.deepEqual(list.online, ['anna/Rain', 'anna/Sea', 'anna/Sun']);

	// A new version of the checks reaches every shader, over several runs.
	const file = tmpFile(list.dir, 'versions.json');
	const old = readVersions(file);
	for (const record of [...Object.values(old.shaders), ...Object.values(old.authors)]) record.checks = CHECKS - 1;
	fs.writeFileSync(file, formatVersions(old));
	for (let run = 0; run < 3; run++) await tap();
	assert.deepEqual(Object.values(readVersions(file).shaders).map(record => record.checks), [CHECKS, CHECKS, CHECKS]);

	// The run's time is up: nothing is drawn, the line of a newcomer stays, and what was built stays online.
	world.commit('anna/shaders', files(5));
	world.commit('bob/shaders', shaders([['Fog', 'Fog.frag']], { 'Fog.frag': good(9) }));
	list.issues.push(issue(2, 'bob'));
	present(list.issues[0]).lastEditedAt = at(second++);
	// The clock jumps past the run's two hours after it started.
	let calls = 0;
	const replies = await list.run({ now: () => calls++ ? 121 * 60_000 : 0 });
	assert.match(present(replies[1]), open);
	assert.match(present(replies[2]), open);
	assert.match(list.authors, /bob/);
	assert.deepEqual(list.online, ['anna/Rain', 'anna/Sea', 'anna/Sun']);
});

test('every run starts at another author: slow ones ahead keep nobody out for good, and the lists keep their order', { skip }, async () => {
	const world = github();
	for (const [n, name] of ['anna', 'bob', 'carl'].entries()) world.commit(`${name}/shaders`, shaders([['Rain', 'Rain.frag']], { 'Rain.frag': good(n) }));
	const list = new List(['# Authors', ...['anna', 'bob', 'carl'].map(name => `- [${name}](https://github.com/${name}/shaders)`), ''].join('\n'));
	// The run's two hours are over after its first picture, so each run has room for one author.
	let time = 0;
	class Slow extends Chrome {
		override call: Chrome['call'] = (name, request) => {
			time += 121 * 60_000;
			return super.call(name, request);
		};
	}
	const run = (turn: number) => list.run({ chrome: new Slow(), now: () => time, turn });
	list.push();
	await run(1);
	assert.deepEqual(list.online, ['bob/Rain']);
	list.push();
	await run(2);
	assert.deepEqual(list.online, ['bob/Rain', 'carl/Rain']);
	list.push();
	await run(3);
	assert.deepEqual(list.online, ['anna/Rain', 'bob/Rain', 'carl/Rain']);
	const report = await build({ authorsFile: tmpFile(list.dir, 'authors.md'), out: tmpFile(list.dir, 'turned'), versionsFile: tmpFile(list.dir, 'versions.json'), turn: 2 });
	assert.deepEqual(report.entries.map(entry => entry.id), ['anna/Rain', 'bob/Rain', 'carl/Rain']);
});

test('joined with nothing drawn: drawn later it is "In the list", refused later the line goes', { skip }, async () => {
	const world = github();
	for (const name of ['anna', 'bob']) world.commit(`${name}/shaders`, shaders([['Rain', 'Rain.frag']], { 'Rain.frag': good(1) }));
	const list = new List();
	list.issues.push(issue(1, 'anna'), issue(2, 'bob'));
	// The run's time is up right after it started.
	const late = () => {
		let calls = 0;
		return { now: () => calls++ ? 121 * 60_000 : 0 };
	};
	await list.run(late());
	assert.match(list.authors, /anna[\s\S]*bob/);
	assert.deepEqual(list.ids(), []);

	world.commit('bob/shaders', { 'Rain.frag': 'void main() { nonsense }\n' });
	for (const [i, one] of list.issues.entries()) one.lastEditedAt = at(20 + i);
	const replies = await list.run();
	assert.match(present(replies[1]), /^\*\*In the list:\*\* Rain [\s\S]*Close this issue to take them off, reopen it to bring them back\.$/);
	assert.match(present(replies[2]), /^\*\*Not in the list:\*\* Rain /);
	assert.equal(list.authors, '# Authors\n- [anna](https://github.com/anna/shaders) #1\n');
});

test('an update names what changed and counts the rest: none, one, thirteen', () => {
	const commit = 'b'.repeat(40);
	const record = (sha256: string, at: string) => ({ author: 'm', sha256, commit: at });
	const updated = (rest: number, refused: Result['refused'] = []): string => {
		const names = ['Level', ...Array.from({ length: rest }, (_, i) => `Other${i}`)];
		const before = emptyVersions();
		const after = emptyVersions();
		for (const name of names) {
			before.shaders[`m/${name}`] = record('old', 'a'.repeat(40)) as never;
			after.shaders[`m/${name}`] = record(name === 'Level' ? 'new' : 'old', commit) as never;
		}
		const line = { name: 'm', address: 'https://github.com/m/x', issue: 1 };
		const result: Result = { entries: names.map(name => ({ id: `m/${name}`, name })), refused, problems: [], unlisted: [], authors: { m: 'built' }, commits: { m: commit } };
		return replyTo({ number: 1, stamp: at(1), line, before: line }, result, before, after, SITE);
	};
	const level = '**Updated:** Level (commit `bbbbbbb`).';
	assert.equal(updated(0), level);
	assert.equal(updated(1), `${level} The other one is unchanged.`);
	assert.equal(updated(13), `${level} The other 13 are unchanged.`);
	// With one refused, the unchanged ones are not all the others.
	const refused = [{ author: 'm', id: 'm/Fog', why: 'does not compile' }];
	assert.ok(updated(1, refused).startsWith(`${level} One other is unchanged.\n\n`));
	assert.ok(updated(13, refused).startsWith(`${level} 13 others are unchanged.\n\n`));
});

test('a run that broke says what is known: before the check, after it, and for a closed issue', () => {
	const dir = tmp('community-broke-');
	const file = (name: string): string => tmpFile(dir, name);
	const line = { name: 'm', address: 'https://github.com/m/x', issue: 1 };
	fs.writeFileSync(file('requests.json'), JSON.stringify([{ number: 1, stamp: at(1), line }, { number: 2, stamp: at(2), closed: ['n'] }]));
	const replies = (...args: string[]): string[] => {
		execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'build', 'issue.ts'), 'reply', '--site', SITE, '--broke', ...args], { cwd: dir });
		return [1, 2].map(number => fs.readFileSync(file(`replies/${number}.md`), 'utf8').replace(/\n\n<!-- checked .* -->\n$/, ''));
	};
	assert.deepEqual(replies(), [BROKE, BROKE_CLOSED]);
	fs.writeFileSync(file('result.json'), '{}');
	assert.deepEqual(replies('--result', 'result.json'), [BROKE_LATE, BROKE_CLOSED]);
});
