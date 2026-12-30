// The page of a shader. A stranger's code runs after a tap: the one that opened the page from a list, or the one
// on Run. An address alone shows the picture.
import { find, make, opensHere, still } from './elements.ts';
import { recall, take, type Place } from './memory.ts';
import { canOpenApp, NO_APP, RELEASES } from '../open-in-app.ts';
import { halt, prepare, run, setAudible } from './running.ts';

const stage = find('.stage');
const runButton = find<HTMLButtonElement>('.run');
const stopButton = find<HTMLButtonElement>('.stop');
const soundButton = find<HTMLButtonElement>('.sound');
const status = find('.about [role=status]');
const back = find<HTMLAnchorElement>('.back');
const { run: file, engine } = stage.dataset;

// On an Android phone the page can open the shader in the app; anywhere else the address could only fail.
find<HTMLAnchorElement>('.open-app').hidden = !canOpenApp(navigator.userAgent);

// The browser came back from a link to the app, so the app is not on this phone. It comes back to the page that is
// open, so that the address only gains the fragment and nothing loads again: on load and on that change alike.
// The next visit has no fragment.
function tellNoApp(): void {
	if (location.hash !== `#${NO_APP}`) return;
	history.replaceState(history.state, '', location.pathname + location.search);
	status.replaceChildren('The ShaderEditor test build is not on this phone. ', make('a', { href: RELEASES, rel: 'noopener', textContent: 'Get it here.' }));
}
tellNoApp();
addEventListener('hashchange', tellNoApp);

function start(file: string, engine: string): void {
	status.textContent = '';
	void run(stage, {
		file,
		engine,
		touch: stage.dataset.touch !== undefined,
		motion: stage.dataset.motion !== undefined,
		sound: stage.dataset.sound !== undefined,
		began() {
			stopButton.hidden = false;
			if (document.activeElement === runButton) stopButton.focus();
		},
		sounds(isHeard) {
			soundButton.hidden = isHeard === null;
			soundButton.textContent = isHeard ? 'Sound on' : 'Sound off';
			soundButton.ariaChecked = String(isHeard === true);
			if (isHeard === null) status.textContent = 'Its sound cannot be made on this device. The picture runs all the same.';
		},
		deaf() {
			status.textContent = 'It cannot hear: the microphone was not allowed, or there is none. It runs as in silence.';
		},
		standsIn() {
			status.textContent = 'In the app this hears what the phone plays. Here it hears your microphone.';
		},
		unmoved() {
			status.textContent = 'No motion sensor answers here: it is drawn as a phone held still.';
		},
		ended(why) {
			stopButton.hidden = soundButton.hidden = true;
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
	soundButton.addEventListener('click', () => setAudible(soundButton.ariaChecked !== 'true'));
	stopButton.addEventListener('click', () => {
		halt();
		runButton.focus();
	});
	if (wasTapped && !still.matches) start(file, engine);
	else prepare(engine);
}
