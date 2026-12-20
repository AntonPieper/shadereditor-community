// An address without a page: says what was there, as far as the address tells, and leads on from a shader's old id.
import type { MovedIds } from '../../../format/site.ts';
import { shaderAddress, TOP } from '../addresses.ts';
import { SITE_NAME } from '../words.ts';
import { find } from './elements.ts';

const heading = find('h1');
const sentence = find('.message p');
const onward = find<HTMLAnchorElement>('.onward');

function say(title: string, text: string): void {
	heading.textContent = title;
	document.title = `${title} · ${SITE_NAME}`;
	sentence.textContent = text;
}

async function leadOn(id: string): Promise<void> {
	const answer = await fetch(`${TOP}moved-ids.json`);
	if (!answer.ok) return;
	const { moved } = await answer.json() as MovedIds;
	const to = Object.hasOwn(moved, id) ? moved[id] : undefined;
	if (to !== undefined && to !== id) location.replace(shaderAddress(to));
}

function idIn(path: string): string | null {
	try {
		return decodeURIComponent(/^shaders\/(.+?)\/?$/.exec(path)?.[1] ?? '') || null;
	} catch {
		return null;
	}
}

const path = location.pathname.startsWith(TOP) ? location.pathname.slice(TOP.length) : '';
const id = idIn(path);
const list = /^((?:by\/)?[A-Za-z0-9-]+\/)\d+\/?$/.exec(path)?.[1];
if (id !== null) {
	say('This shader is gone', 'Its author removed it or gave it another name.');
	leadOn(id).catch(() => { /* it stays gone */ });
} else if (list !== undefined) {
	say('Nothing here', 'This list has fewer pages now.');
	onward.href = TOP + list;
	onward.textContent = 'Its first page';
}
