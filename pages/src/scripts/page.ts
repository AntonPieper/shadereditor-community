// What every page does: it tells the shader's page which list it was opened from, lets the picture that was tapped
// grow into the stage and shrink back, and has the search.
import { find, opensHere } from './elements.ts';
import { isReturn, keep, recall } from './memory.ts';
import './search.ts';

const entryLinks = (): HTMLAnchorElement[] => [...document.querySelectorAll<HTMLAnchorElement>('.entry a')];
const linkTo = (address: string | null | undefined): HTMLAnchorElement | undefined => entryLinks().find(link => link.href === address);

find('header nav').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

// Back from a shader that the keyboard opened, it goes on at its entry.
if (isReturn()) linkTo(recall('opened'))?.focus({ preventScroll: true });

document.addEventListener('click', event => {
	const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('.entry a') : null;
	if (!link || !opensHere(event)) return;
	const { view, name = '' } = document.body.dataset;
	keep('list', { address: location.href, name: view === 'search' ? 'the search' : name });
	keep('tapped', link.href);
	const isByKeyboard = event.detail === 0;
	keep('opened', isByKeyboard ? link.href : null);
});

/** The stage has the name `shader` in gallery.css; its entry has it while the one becomes the other. */
function nameEntry(transition: ViewTransition | null, shader: string | null | undefined): void {
	if (!transition) return;
	transition.ready.catch(() => { /* the browser left it out: the page is there without it */ });
	const picture = linkTo(shader)?.querySelector('img');
	if (!picture) return;
	picture.style.viewTransitionName = 'shader';
	const forget = () => { picture.style.viewTransitionName = ''; };
	transition.finished.then(forget, forget);
}
addEventListener('pageswap', event => nameEntry(event.viewTransition, event.activation?.entry.url));
addEventListener('pagereveal', event => nameEntry(event.viewTransition, window.navigation?.activation?.from?.url));
