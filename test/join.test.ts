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
import { BROKE, commentOn, ownComments, type Comment, type Outcome } from '../build/comment.ts';
import { addressIn, emptied, plan, settle, type Issue, type Request, type Result } from '../build/join.ts';
import { emptyVersions, formatVersions, readVersions } from '../build/versions.ts';
import { good, MIT, png, present, readme, skip, tmp, World, type Files } from './helpers.ts';

/** The repositories of the tests stand at GitHub. */
function github(): World {
	const world = new World();
	process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/';
	return world;
}

const SITE = 'https://owner.github.io/community/';
const BOX = '- [ ] Changed something? Tap this box. It is empty again when the answer below is new.';
const at = (second: number): string => `2026-12-23T10:00:${String(second).padStart(2, '0')}Z`;

/** An issue as the query gives it, opened by `login` for its repository `name`. */
function issue(number: number, login: string, { name = 'shaders', body = `https://github.com/${login}/${name}\n\n${BOX}\n`, ...more }: Partial<Issue> & { name?: string } = {}): Issue {
	return { number, title: `Add ${login}/${name}`, body, state: 'OPEN', createdAt: at(number), userContentEdits: { nodes: [] }, closedAt: null, author: { login }, timelineItems: { nodes: [] }, ...more };
}

const edit = (second: number, login = 'anna') => ({ editedAt: at(second), editor: { __typename: login === 'github-actions' ? 'Bot' : 'User', login } });
/** Somebody taps the box of an issue. */
function tap(one: Issue | undefined, second: number): void {
	present(one).userContentEdits.nodes.unshift(edit(second));
}

const BOT = 'github-actions[bot]';
const comment = (number: number, body: string, login = BOT, id = 1): Comment => ({ id, issue_url: `https://api.github.com/repos/o/r/issues/${number}`, body, user: { login } });
/** What a comment shows, without its marks and the moment of the check. */
const shown = (body: string): string => body.replace(/\n*<!-- checked .* -->\n$/, '').replace(/<!-- list.* -->\n/, '').replace(/(Checked|Tried) \d\d \w{3} \d{4} \d\d:\d\d UTC/g, '$1 now');

const shaders = (items: [string, string][], files: Files = {}): Files => ({
	LICENSE: MIT,
	'README.md': readme([['First steps', items.map(([name, file]) => [name, file, 'A sentence'])]]),
	...files,
});

const tmpFile = (dir: string, name: string): string => path.join(dir, name);

/** The list's repository on this computer. A run takes the steps of the workflow, and its comments stay. */
class List {
	readonly dir = tmp('community-list-');
	/** How many runs built. */
	built = 0;
	private site: string | undefined;
	/** The shaders of the site that is online. */
	online: string[] = [];
	/** Where main is, and what the online site was made from, as `built-from` has it. */
	private head = 0;
	private made = 0;
	hidden = '';
	readonly issues: Issue[] = [];
	/** The bot's comments. */
	readonly comments: Comment[] = [];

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
	 * What the run wrote, by issue number, as it is shown. `meanwhile` happens between intake and build. A run that is
	 * `broke` pushed authors.md and versions.json, and its site did not go online.
	 */
	async run({ broke = false, meanwhile = (): void => {}, chrome = new Chrome(), now, turn }: { broke?: boolean; meanwhile?: () => void; chrome?: Chrome; now?: () => number; turn?: number } = {}): Promise<Record<number, string>> {
		const run = tmp('community-run-');
		const file = (name: string): string => tmpFile(run, name);
		for (const name of ['authors.md', 'versions.json']) if (fs.existsSync(tmpFile(this.dir, name))) fs.copyFileSync(tmpFile(this.dir, name), file(name));
		fs.writeFileSync(file('hidden.md'), this.hidden);
		fs.writeFileSync(file('issues.json'), JSON.stringify(this.issues));
		fs.writeFileSync(file('comments.json'), JSON.stringify([this.comments]));
		const isBuilt = this.step(run, 'plan', '--issues', 'issues.json', '--made', `${this.made}`, '--head', `${this.head}`).trim() === 'build=true';
		const results: string[] = [];
		meanwhile();
		if (isBuilt) {
			const out = tmpFile(this.dir, `site${++this.built}`);
			fs.copyFileSync(file('versions.json'), file('after.json'));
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
		for (const name of fs.readdirSync(file('replies')).filter(one => one.endsWith('.md'))) {
			const number = Number.parseInt(name);
			const body = fs.readFileSync(file(`replies/${name}`), 'utf8');
			const id = file(`replies/${number}.id`);
			if (fs.existsSync(id)) present(this.comments.find(one => one.id === Number(fs.readFileSync(id, 'utf8')))).body = body;
			else this.comments.push(comment(number, body, BOT, this.comments.length + 1));
			replies[number] = shown(body);
		}
		return replies;
	}
}

/** The comment after a request of the author `m`, whose line has issue 1. */
const LINE = { name: 'm', address: 'https://github.com/m/x', issue: 1 };
const NOTHING: Result = { entries: [], refused: [], problems: [], unlisted: [], authors: {}, commits: {} };
const commented = (request: Partial<Request>, outcome: Partial<Outcome>, said: string | null = null): string =>
	commentOn({ number: 1, stamp: at(1), ...request }, { result: null, hasBroken: false, before: emptyVersions(), after: emptyVersions(), hidden: new Set(), site: SITE, at: at(59), ...outcome }, said);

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
	const waiting = (issue: Issue, ...comments: Comment[]) => plan([issue], ownComments(comments), '', emptyVersions(), branches).requests.map(request => request.number);
	const mark = (second: number, login = BOT, id = 1) => comment(2, `x\n\n<!-- checked ${at(second)} -->\n`, login, id);
	assert.deepEqual(waiting(issue(1, 'bob', { title: 'Report: anna/Rain', body: 'https://github.com/bob/x' })), []);
	const asked = issue(2, 'carl', { body: `https://github.com/bob/x\n\n${BOX}` });
	assert.deepEqual(waiting(asked), [2]);
	assert.deepEqual(waiting(asked, mark(2)), []);
	assert.deepEqual(waiting({ ...asked, userContentEdits: { nodes: [edit(30)] } }, mark(2)), [2]);
	assert.deepEqual(waiting({ ...asked, timelineItems: { nodes: [{ createdAt: at(30) }] } }, mark(2)), [2]);
	// The bot empties the box: that asks for nothing, and hides no request made just before.
	assert.deepEqual(waiting({ ...asked, userContentEdits: { nodes: [edit(30, 'github-actions')] } }, mark(2)), []);
	assert.deepEqual(waiting({ ...asked, userContentEdits: { nodes: [edit(31, 'github-actions'), edit(30)] } }, mark(2)), [2]);
	for (const login of ['mallory', 'github-actions']) assert.deepEqual(waiting(asked, mark(50, login)), [2], 'a person\'s comment');
	// Separate replies from before: the newest counts, and is the one that is edited.
	const old = [mark(30, BOT, 8), mark(2, BOT, 7)];
	assert.deepEqual(waiting({ ...asked, userContentEdits: { nodes: [edit(30)] } }, ...old), []);
	assert.equal(ownComments(old).get(2)?.id, 8);
	// Closed, and nothing of it in the list: nothing to say.
	assert.deepEqual(waiting(issue(3, 'dora', { state: 'CLOSED', closedAt: at(40) })), []);
	// Closed, but the run that took it off broke, so its comment still names the list: a tap sets it right.
	const stale = comment(3, `<!-- list ${'a'.repeat(40)} 2 -->\n### 2 shaders are in the list\n\n<!-- checked ${at(40)} -->\n`, BOT, 9);
	assert.deepEqual(waiting(issue(3, 'dora', { state: 'CLOSED', closedAt: at(40), userContentEdits: { nodes: [edit(41)] } }), stale), [3]);
});

test('accepted, unchanged, updated, refused, closed and reopened', { skip }, async () => {
	const world = github();
	const two: [string, string][] = [['Sunset drive', 'Sunset.frag'], ['Rain', 'Rain.frag']];
	const first = world.commit('anna/shaders', shaders(two, { 'Sunset.frag': good(1), 'Rain.frag': good(2), 'Fog.frag': good(3) }));
	const list = new List();
	list.issues.push(issue(1, 'anna'));

	const from = (commit: string): string => `[See them on the site](<${SITE}by/anna/>), from commit [\`${commit.slice(0, 7)}\`](<https://github.com/anna/shaders/commit/${commit}>)`;
	const leave = 'Close this issue to take them off, reopen it to bring them back.';
	assert.deepEqual(await list.run(), {
		1: `### 2 shaders are in the list\n\n${from(first)}\n\nNot listed, as your README has no line for it: Fog.frag\n\n${leave}\n\nChecked now`,
	});
	assert.equal(list.authors, '# Authors\n- [anna](https://github.com/anna/shaders) #1\n');
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);
	assert.deepEqual(await list.run(), {}, 'nothing waits');

	tap(list.issues[0], 10);
	assert.deepEqual(await list.run(), {
		1: `### 2 shaders are in the list\n\n${from(first)}\n\nNot listed, as your README has no line for it: Fog.frag\n\n${leave}\n\nChecked now`,
	});

	const second = world.commit('anna/shaders', { 'Sunset.frag': good(4), 'Fog.frag': null });
	tap(list.issues[0], 11);
	assert.deepEqual(await list.run(), {
		1: `### 2 shaders are in the list\n\n${from(second)}\n\nUpdated in this commit: [Sunset drive](<${SITE}shaders/anna/Sunset/>)\n\n${leave}\n\nChecked now`,
	});

	const third = world.commit('anna/shaders', { 'Sunset.frag': 'void main() { nonsense }\n' });
	tap(list.issues[0], 12);
	const refused = present((await list.run())[1]);
	assert.ok(refused.startsWith('### 2 shaders are in the list, 1 needs a fix\n\n> [!WARNING]\n> **Sunset drive**: does not compile: Sunset.frag'), refused);
	assert.ok(refused.endsWith(`\n> \n> The list keeps the last good version.\n> \n> Push the fix, then tap the box above.\n\n${from(third)}\n\n${leave}\n\nChecked now`), refused);
	// A tap without a new commit does not lose what is to be fixed.
	tap(list.issues[0], 13);
	assert.deepEqual(await list.run(), { 1: refused });
	assert.equal(list.built, 3);
	// Nor does it when the comment is gone: the shaders are looked at again.
	list.comments.length = 0;
	assert.deepEqual(await list.run(), { 1: refused });
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);

	Object.assign(present(list.issues[0]), { state: 'CLOSED', closedAt: at(14) });
	assert.deepEqual(await list.run(), { 1: '### Off the list\n\nYour 2 shaders are off the site. Reopen this issue to bring them back.\n\nChecked now' });
	assert.equal(list.authors, '# Authors\n');
	assert.deepEqual(list.ids(), []);

	world.commit('anna/shaders', { 'Sunset.frag': good(4) });
	Object.assign(present(list.issues[0]), { state: 'OPEN', closedAt: null, timelineItems: { nodes: [{ createdAt: at(15) }] } });
	assert.match(present((await list.run())[1]), /^### 2 shaders are in the list\n\n\[See/);
	assert.deepEqual(list.ids(), ['anna/Rain', 'anna/Sunset']);

	// A broken run says so, and the box tries again.
	tap(list.issues[0], 16);
	const head = world.commit('anna/shaders', { 'Rain.frag': good(6) });
	const online = shown(present(list.comments[0]).body);
	assert.deepEqual(await list.run({ broke: true }), { 1: `> [!WARNING]\n> ${BROKE}\n> \n> Tried now\n\n${online}` }, 'what is not online is not said');
	// The next run, whoever starts it, brings the site and says it.
	assert.match(present((await list.run())[1]), new RegExp(`^### 2 shaders are in the list\\n\\n.*${head.slice(0, 7)}`));
	assert.equal(list.comments.length, 1);
});

test('the next run brings what the published site lacks, whatever started it', { skip }, async () => {
	const world = github();
	world.commit('anna/shaders', shaders([['Rain', 'Rain.frag'], ['Sun', 'Sun.frag']], { 'Rain.frag': good(1), 'Sun.frag': good(2) }));
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	let pushed = '';
	const broken = present((await list.run({ broke: true, meanwhile: () => { pushed = world.commit('anna/shaders', { 'Rain.frag': good(3) }); } }))[1]);
	assert.equal(broken, `> [!WARNING]\n> ${BROKE}\n> \n> Tried now`);
	assert.match(list.authors, /anna/, 'a push during the run is taken: the line of the newer commit stays');
	assert.equal(readVersions(tmpFile(list.dir, 'versions.json')).authors.anna?.commit, pushed);

	// A stranger's bug report: no sign-up, but the site is behind.
	list.issues.push(issue(2, 'bob', { title: 'Typo', body: 'There is a typo' }));
	const mended = await list.run();
	assert.deepEqual(Object.keys(mended), ['1'], 'no comment on the report');
	assert.match(present(mended[1]), /^### 2 shaders are in the list\n\n\[See/, 'and the warning goes');
	assert.deepEqual(list.online, ['anna/Rain', 'anna/Sun']);

	// Another run brings a new commit nobody tapped for: the comment says so, and asks for nothing.
	world.commit('anna/shaders', { 'Sun.frag': good(5) });
	list.push();
	assert.match(present((await list.run())[1]), /Updated in this commit: \[Sun\]/);
	assert.deepEqual(await list.run(), {});

	// The same when the waiting run of `hide` was replaced by it.
	list.hidden = '# Hidden\n- anna/Rain\n';
	list.push();
	await list.run();
	assert.deepEqual(list.online, ['anna/Sun']);
	tap(list.issues[0], 19);
	assert.match(present((await list.run())[1]), /^### 1 shader is in the list\n/, 'a hidden one does not count');

	// With every shader hidden a tap says so, and the next one builds nothing.
	list.hidden += '- anna/Sun\n';
	world.commit('anna/shaders', { 'Sun.frag': good(4) });
	tap(list.issues[0], 20);
	assert.match(present((await list.run())[1]), /taken off after a report/);
	tap(list.issues[0], 21);
	assert.match(present((await list.run())[1]), /^### Not in the list\n\nCommit .* taken off after a report\.\n\nChecked now$/);
});

test('nothing a stranger wrote is markup, a link or a mention in a reply, and a reply can always be posted', () => {
	const bad = 'GH-1 $x$ ![x](https://evil.test/p.png) @octocat &commat;octocat <!-- checked 9999-01-01T00:00:00Z --> [prize](www.evil.test) #1';
	// The comment's own links and marks are not the stranger's.
	const none = (reply: string): void => assert.doesNotMatch(shown(reply).replace(/\[(?:See them on the site|`\w{7}`)\]\(<[^>]*>\)|\[!WARNING\]/g, ''), /(?<!\\)!?\[|(?<!\\)\]\(|@octocat|&commat|<!--|:\/\/|www\.|#1|GH-1|(?<!<span>)\$/, reply);
	const refusal = (body: string): string => commented(present(plan([issue(1, 'mallory', { body: `${body}\n\n${BOX}` })], new Map(), '', emptyVersions(), () => ['main']).requests[0]), {});
	const failed = (why: string): string => commented({ line: LINE }, { result: { ...NOTHING, problems: [{ who: '**m**', why }], refused: [{ author: 'm', id: `m/${why}`, why }], authors: { m: 'built' }, commits: { m: 'a'.repeat(40) } } });
	// What starts a line starts no heading, quote or list.
	for (const start of ['# big', '> quote', '- item', '+ item', '1. one']) {
		const reply = failed(start);
		assert.doesNotMatch(reply.replaceAll(/^> /gm, ''), /^(#(?!## Not in the list$)|>|-|\+|\d+\.)/m, reply);
	}
	// Two spans never touch: `$$` at both ends of a paragraph is typeset whatever spans them.
	assert.match(failed('$$x$$'), /: (<span>\$<\/span>\u200b){2}x(<span>\$<\/span>\u200b){2}$/m);
	none(refusal('https://[prize](https://evil.test)![x](https://evil.test/p.png)/,@octocat'));
	none(refusal('https://github.com/mallory/x/tree/%40octocat%20%3C!--%20checked%209999-01-01T00:00:00Z%20--%3E%20%5Bprize%5D%28https:%2F%2Fevil.test%29'));
	assert.ok(refusal(`https://[${'a'.repeat(65_440)}`).length <= 65_536);

	// The same for everything the build read from a repository.
	const commit = 'a'.repeat(40);
	const ids = Array.from({ length: 200 }, (_, i) => `m/${i}`);
	const after = { ...emptyVersions(), shaders: Object.fromEntries(ids.map(id => [id, { author: 'm', commit, sha256: '1' } as never])) };
	const result: Result = {
		entries: ids.map(id => ({ id, name: bad })), authors: { m: 'built' }, commits: { m: commit }, problems: [],
		refused: ids.map((id, i) => ({ author: 'm', id, why: `${i} ${bad} ${'&<@'.repeat(500)}` })),
		unlisted: ids.map(() => ({ author: 'm', file: `${bad}.frag` })),
	};
	const reply = commented({ line: LINE }, { result, after });
	none(reply);
	assert.ok(reply.length <= 65_536);
	// Cut or not, the next run finds its marks.
	const own = present(ownComments([comment(1, reply)]).get(1));
	assert.equal(own.stamp, at(1));
	assert.ok(present(own.list).startsWith(`<!-- list ${commit} 200 -->\n### 200 shaders`));
});

test('an issue with a line always counts; one issue, one line, also when nothing comes of it', () => {
	const world = github();
	for (const name of ['anna/shaders', 'anna/more']) world.commit(name, { a: '1' });
	const lines = (...requests: Issue[]) => (text: string) => plan(requests, new Map(), text, emptyVersions());

	const emptied = issue(1, 'anna', { title: 'done', body: 'bye', state: 'CLOSED', closedAt: at(9) });
	assert.equal(lines(emptied)('- [anna](https://github.com/anna/shaders) #1\n').authors.trim(), '');

	const old = '- [anna](https://github.com/anna/shaders)\n';
	const folders = ['a', 'b'].map((folder, i) => issue(i + 1, 'anna', { body: `https://github.com/anna/shaders/tree/main/${folder}\n\n${BOX}` }));
	const two = lines(...folders)(old);
	assert.equal(settle(two.authors, two.requests, NOTHING, emptyVersions()), old);

	// Edited to a repository that another line names: the issue's own line goes.
	const both = '- [painter](https://github.com/anna/more)\n- [anna](https://github.com/anna/shaders) #3\n';
	const moved = lines(issue(3, 'anna', { name: 'more' }))(both);
	assert.equal(moved.authors, '- [painter](https://github.com/anna/more) #3\n');
	// The line stands, address unchanged, whatever the build says.
	assert.equal(settle(moved.authors, moved.requests, NOTHING, emptyVersions()), moved.authors);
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
	assert.match(present(replies[1]), /^### Not in the list\n\n> \[!WARNING\]\n> \*\*Good\*\*: no licence: .*\n> \n> Push the fix, then tap the box above\.\n\nChecked now$/);
	assert.match(present(replies[2]), /^### 1 shader is in the list, 1 needs a fix\n/);
	assert.match(present(replies[2]), /^> \*\*Blob\*\*: /m);
	assert.doesNotMatch(present(replies[2]), /@anna|<b>/);
	assert.match(present(replies[3]), /not yours/);
	assert.equal(replies[4], '### Not in the list\n\n> [!WARNING]\n> The repository cannot be reached. Is it public? Change this issue to try again.\n\nChecked now');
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
	assert.match(present((await list.run())[5]), /^### 1 shader is in the list\n/);
	assert.equal(list.authors, '# Authors\n- [painter](https://github.com/anna/shaders) #5\n');

	list.issues.push(issue(6, 'anna', { name: 'more' }), issue(7, 'painter', { name: 'x' }));
	const replies = await list.run();
	assert.match(present(replies[6]), /^### 1 shader is in the list\n/);
	assert.match(present(replies[7]), /name of your account is taken/);
	list.issues.push(issue(8, 'anna', { name: 'empty' }));
	assert.match(present((await list.run())[8]), /one repository for each account, and yours is https:\u200b\/\/github\.com\/anna\/more/);

	const moved = present(list.issues[0]);
	moved.body = `https://github.com/anna/empty\n\n${BOX}`;
	tap(moved, 20);
	const reply = present((await list.run())[5]);
	assert.match(reply, /^### 1 shader is in the list\n\n> \[!WARNING\]\n> .* cannot be used: there is no README\.md[\s\S]*The list keeps what it has\./);
	assert.match(list.authors, /\[painter\]\(https:\/\/github\.com\/anna\/shaders\) #5/);
	assert.ok(list.ids().includes('painter/Good'));
});

test('one author\'s time and a run\'s are bounded: what is left stays open, and a tap goes on', { skip }, async () => {
	const world = github();
	const three: [string, string][] = [['Rain', 'Rain.frag'], ['Sun', 'Sun.frag'], ['Sea', 'Sea.frag']];
	const files = (n: number): Files => ({ 'Rain.frag': good(n), 'Sun.frag': good(n + 1), 'Sea.frag': good(n + 2) });
	world.commit('anna/shaders', shaders(three, files(1)));
	// Every call of Chrome takes ten minutes of the build's clock: one shader is drawn for each author and run.
	let time = 0;
	class Slow extends Chrome {
		override call: Chrome['call'] = (name, request) => {
			time += 10 * 60_000;
			return super.call(name, request);
		};
	}
	const slow = () => ({ chrome: new Slow(), now: () => time });
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	let second = 10;
	const again = async (): Promise<string> => {
		tap(list.issues[0], second++);
		return present((await list.run(slow()))[1]);
	};
	const open = /Some shaders are not drawn yet/;
	assert.match(await again(), open);
	assert.match(await again(), open);
	assert.doesNotMatch(await again(), open);
	assert.deepEqual(list.online, ['anna/Rain', 'anna/Sea', 'anna/Sun']);

	// A new version of the checks reaches every shader, over several runs.
	const file = tmpFile(list.dir, 'versions.json');
	const old = readVersions(file);
	for (const record of [...Object.values(old.shaders), ...Object.values(old.authors)]) record.checks = CHECKS - 1;
	fs.writeFileSync(file, formatVersions(old));
	for (let run = 0; run < 3; run++) await again();
	assert.deepEqual(Object.values(readVersions(file).shaders).map(record => record.checks), [CHECKS, CHECKS, CHECKS]);

	// The run's time is up: nothing is drawn, the line of a newcomer stays, and what was built stays online.
	world.commit('anna/shaders', files(5));
	world.commit('bob/shaders', shaders([['Fog', 'Fog.frag']], { 'Fog.frag': good(9) }));
	list.issues.push(issue(2, 'bob'));
	tap(list.issues[0], second++);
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

test('joined with nothing drawn: drawn later it is in the list, refused later the line goes', { skip }, async () => {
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
	for (const [i, one] of list.issues.entries()) tap(one, 20 + i);
	const replies = await list.run();
	assert.match(present(replies[1]), /^### 1 shader is in the list\n\n\[See/);
	assert.match(present(replies[2]), /^### Not in the list\n\n> \[!WARNING\]\n> \*\*Rain\*\*: /);
	assert.equal(list.authors, '# Authors\n- [anna](https://github.com/anna/shaders) #1\n');
});

test('an update names what is new, changed and gone, not what stayed', () => {
	const commit = 'b'.repeat(40);
	const record = (sha256: string) => ({ author: 'm', sha256, commit }) as never;
	const ids = ['Level', 'Fog', ...Array.from({ length: 13 }, (_, i) => `Same${i}`)];
	const before = { ...emptyVersions(), shaders: { 'm/Level': record('old'), 'm/Rain': record('old'), ...Object.fromEntries(ids.slice(2).map(id => [`m/${id}`, record('same')])) } };
	const after = { ...emptyVersions(), shaders: Object.fromEntries(ids.map(id => [`m/${id}`, record('same')])) };
	const result: Result = { ...NOTHING, entries: ids.map(id => ({ id: `m/${id}`, name: id })), authors: { m: 'built' }, commits: { m: commit } };
	const body = commented({ line: LINE, before: LINE }, { result, before, after });
	assert.ok(body.includes(`\n\nUpdated in this commit: [Level](<${SITE}shaders/m/Level/>)\n\nNew in this commit: [Fog](<${SITE}shaders/m/Fog/>)\n\nTaken off: Rain\n\n`), body);
	assert.doesNotMatch(body, /Same/);
});

test('what the time was too short for is named, and what to do if it stays so', () => {
	const after = { ...emptyVersions(), authors: { m: { address: 'https://github.com/m/shaders', commit: null, checks: null } } };
	const result: Result = { ...NOTHING, waiting: ['m/noise', 'm/Rain', 'other/x'], authors: { m: 'built' }, commits: { m: 'b'.repeat(40) } };
	const body = commented({ line: LINE }, { result, after });
	assert.match(body, /Not looked at yet, as the time was up: noise, Rain\. If they still wait after a few taps, .*make them smaller, or fewer\./);
	assert.match(body, /Tap the box above to go on/);
	assert.doesNotMatch(commented({ line: LINE }, { result: { ...result, waiting: [] }, after }), /Not looked at/);
});

test('a request that came to nothing is a warning above what was said of the list, which stays', () => {
	const said = '<!-- list abc 14 -->\n### 14 shaders are in the list\n\nChecked 23 Dec 2026 09:46 UTC';
	const comes = (request: Partial<Request>, outcome: Partial<Outcome>, why: string, before: string | null = said): void => {
		const body = commented(request, outcome, before);
		assert.ok(body.startsWith(`> [!WARNING]\n> ${why}`), body);
		assert.equal(ownComments([comment(1, body)]).get(1)?.list, before);
	};
	comes({ line: LINE }, { hasBroken: true }, BROKE);
	comes({ line: LINE }, { hasBroken: true }, BROKE, null);
	comes({ closed: ['m'] }, { hasBroken: true, result: NOTHING }, BROKE);
	// Not reachable, so no commit: what is said is found again all the same.
	const unreachable = commented({ line: LINE }, { result: { ...NOTHING, problems: [{ who: '**m**', why: 'gone' }], authors: { m: 'gone' } } });
	assert.match(present(ownComments([comment(1, unreachable)]).get(1)?.list), /Your repository cannot be used: gone/);
	comes({ refused: 'No address.', isListed: true }, {}, 'No address. Change this issue to try again. The list keeps what it has.');
});

test('an old run that is run again leaves a newer answer alone', () => {
	const dir = tmp('community-old-');
	const file = (name: string): string => tmpFile(dir, name);
	fs.writeFileSync(file('requests.json'), JSON.stringify([{ number: 1, stamp: at(1), line: LINE }, { number: 2, stamp: at(2), line: LINE }]));
	fs.writeFileSync(file('comments.json'), JSON.stringify([[comment(1, `x\n\n<!-- checked ${at(5)} -->\n`)], [comment(2, `x\n\n<!-- checked ${at(2)} -->\n`, BOT, 7)]]));
	execFileSync(process.execPath, [path.join(import.meta.dirname, '..', 'build', 'issue.ts'), 'reply', '--site', SITE, '--broke'], { cwd: dir });
	assert.deepEqual(fs.readdirSync(file('replies')).sort(), ['2.id', '2.md']);
	assert.equal(fs.readFileSync(file('replies/2.id'), 'utf8'), '7');
});

test('of the issue only the box is emptied, and only when it is ticked, the template\'s and answered', () => {
	const ticked = BOX.replace('[ ]', '[x]');
	const asked = (body: string, ...edits: ReturnType<typeof edit>[]) => issue(1, 'anna', { body, userContentEdits: { nodes: edits } });
	const text = (box: string): string => `https://github.com/anna/x  \r\n\r\n- [x] mine\r\n${box}\r\n\tend \n\n`;
	assert.equal(emptied(asked(text(ticked), edit(5)), at(5)), text(BOX));
	assert.equal(emptied(asked(text(ticked.replace('[x]', '[X]'))), at(1)), text(BOX));
	assert.equal(emptied(asked(text(ticked), edit(6), edit(5)), at(5)), null, 'asked again meanwhile');
	for (const body of ['', text(BOX), text(''), text(`> ${ticked}`), text(ticked.replace('Tap', 'Press')), text(`${ticked}\r\n${ticked}`)]) assert.equal(emptied(asked(body), at(1)), null, body);
});

test('what publishes nothing by hand writes no comment either', () => {
	const workflow = fs.readFileSync(path.join(import.meta.dirname, '..', '.github', 'workflows', 'build.yml'), 'utf8');
	for (const job of ['publish', 'reply']) assert.match(workflow, new RegExp(`\\n  ${job}:\\n    needs: .*\\n    if: .*\\(?github\\.event_name != 'workflow_dispatch' \\|\\| inputs\\.publish\\)?\\n`));
});

test('somebody who joins with libraries alone is in the list, and off it on closing', async () => {
	const world = github();
	world.commit('anna/shaders', { LICENSE: MIT, 'README.md': '# Mine\n\n## Libraries\n- [noise](noise/) Smooth noise\n', 'noise/noise.glsl': 'float noise(float x) { return fract(x); }\n' });
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	const reply = present((await list.run())[1]);
	assert.match(reply, /^### 1 library is in the list\n\nLibraries: noise \(version 1\)\n\n\*\*noise\*\* has no picture: it has no main\.frag[^\n]*\n\nClose this issue/);
	assert.match(list.authors, /\[anna\]/);
	present(list.issues[0]).state = 'CLOSED';
	present(list.issues[0]).closedAt = at(30);
	assert.equal(present((await list.run())[1]), '### Off the list\n\nYour libraries are off the site. Reopen this issue to bring them back.\n\nChecked now');
});

test('whose last shader goes stays with the libraries', { skip }, async () => {
	const world = github();
	const libraries = '\n## Libraries\n- [noise](noise/) Smooth noise\n';
	world.commit('anna/shaders', { LICENSE: MIT, 'README.md': `# Mine\n- [Sun](Sun.frag) A sun\n${libraries}`, 'Sun.frag': good(1), 'noise/noise.glsl': 'float noise(float x) { return fract(x); }\n' });
	const list = new List();
	list.issues.push(issue(1, 'anna'));
	assert.match(present((await list.run())[1]), /^### 1 shader is in the list\n\n\[See/);

	world.commit('anna/shaders', { 'README.md': `# Mine\n${libraries}` });
	tap(list.issues[0], 10);
	assert.match(present((await list.run())[1]), /^### 1 library is in the list\n\nLibraries: noise \(version 1\)\n\n\*\*noise\*\* has no picture: it has no main\.frag[^\n]*\n\nTaken off: Sun\n\n/);
	assert.match(list.authors, /\[anna\]/);
	assert.deepEqual(list.ids(), []);
	assert.deepEqual(await list.run(), {}, 'nothing waits');
});
