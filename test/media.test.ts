// When a camera or a microphone is open: never while the page is hidden, never twice, never after the end. The browser is
// made up here, and answers when the test says so. Nothing is awaited that only an answer ends before that answer is
// given: where the code would ask, the test fails at once instead.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hold } from '../gallery/sources/media.ts';

class Track {
	readyState = 'live';
	onended: (() => void) | null = null;
	stop(): void { this.readyState = 'ended'; }
}

/** A browser whose person answers with `answer()`, the oldest question first. */
function browser(hidden = false) {
	const asked: ((stream: unknown) => void)[] = [];
	const tracks: Track[] = [];
	const page = { hidden };
	Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
	Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: () => new Promise(resolve => { asked.push(resolve); }) } } });
	return {
		page,
		asked,
		async answer(): Promise<void> {
			const track = new Track();
			tracks.push(track);
			asked.shift()?.({ getTracks: () => [track] });
			// What follows the answer is done in microtasks.
			await new Promise(setImmediate);
		},
		open: () => tracks.filter(({ readyState }) => readyState === 'live').length,
	};
}

const attach = async () => () => { /* nothing to end */ };

test('opened in a hidden page it asks nobody until the page is shown', async () => {
	const { page, asked, answer, open } = browser(true);
	const opened = hold({ video: true }, attach);
	assert.equal(asked.length, 0);
	const source = await opened;
	page.hidden = false;
	source.resume?.();
	assert.equal(asked.length, 1);
	await answer();
	assert.equal(open(), 1);
	source.close();
	assert.equal(open(), 0);
});

test('shown twice it opens once, whether it is open or on its way', async () => {
	const { asked, answer, open } = browser();
	const opened = hold({ video: true }, attach);
	await answer();
	const source = await opened;
	source.resume?.();
	assert.equal(asked.length, 0, 'open');
	// Every question asked from here on is answered below, so nothing waits for ever.
	source.rest?.();
	source.resume?.();
	source.resume?.();
	assert.equal(asked.length, 1, 'on its way');
	await answer();
	assert.equal(open(), 1);
	source.close();
	assert.equal(open(), 0);
});

test('an answer that comes while the page is hidden opens nothing; shown again, it is asked for anew', async () => {
	const { page, asked, answer, open } = browser();
	const opened = hold({ video: true }, attach);
	page.hidden = true;
	await answer();
	const source = await opened;
	assert.equal(open(), 0);
	page.hidden = false;
	source.resume?.();
	assert.equal(asked.length, 1);
	await answer();
	assert.equal(open(), 1);
	source.close();
	assert.equal(open(), 0);
});

test('an answer that comes after the end opens nothing', async () => {
	const { answer, open } = browser();
	const opened = hold({ video: true }, attach);
	await answer();
	const source = await opened;
	source.rest?.();
	source.resume?.();
	source.close();
	await answer();
	assert.equal(open(), 0);
});
