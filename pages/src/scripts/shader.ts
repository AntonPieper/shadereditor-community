// The page of a shader. A stranger's code runs after a tap: the one that opened the page from a list, or the one
// on Run. An address alone shows the picture.
import { find, opensHere, still } from './elements.ts';
import { recall, take, type Place } from './memory.ts';
import { halt, prepare, run } from './running.ts';

const stage = find('.stage');
const runButton = find<HTMLButtonElement>('.run');
const stopButton = find<HTMLButtonElement>('.stop');
const status = find('.about [role=status]');
const back = find<HTMLAnchorElement>('.back');
const { run: file, engine } = stage.dataset;

function start(file: string, engine: string): void {
	status.textContent = '';
	void run(stage, {
		file,
		engine,
		touch: stage.dataset.touch !== undefined,
		motion: stage.dataset.motion !== undefined,
		began() {
			stopButton.hidden = false;
			if (document.activeElement === runButton) stopButton.focus();
		},
		ended(why) {
			stopButton.hidden = true;
			status.textContent = why;
		},
	});
}

/** Opened by a tap in a list, which is one step back; it stays so when the page is loaded again. */
function openedFrom(): Place | null {
	const state: unknown = history.state;
	if (typeof state === 'object' && state !== null && 'from' in state) return state.from as Place;
	return null;
}

const wasTapped = take('tapped') === location.href;
const list = recall('list');
if (wasTapped && list) history.replaceState({ from: list }, '');

const from = openedFrom();
const place = from ?? list;
if (place) {
	back.href = place.address;
	back.textContent = `Back to ${place.name}`;
}
back.addEventListener('click', event => {
	if (!from || !opensHere(event)) return;
	event.preventDefault();
	history.back();
});

if (file && engine) {
	runButton.hidden = false;
	runButton.addEventListener('click', () => start(file, engine));
	stopButton.addEventListener('click', () => {
		halt();
		runButton.focus();
	});
	if (wasTapped && !still.matches) start(file, engine);
	else prepare(engine);
}
