// Elements of the page, found and made.

/** An element that every page has. */
export function find<Found extends Element = HTMLElement>(selector: string): Found {
	const found = document.querySelector<Found>(selector);
	if (!found) throw new Error(`${selector} is not in the page`);
	return found;
}

type Child = Node | string | null;

/** An element with properties and children; a string is text, never HTML. */
export function make<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, properties: Partial<HTMLElementTagNameMap[Tag]>, ...children: Child[]): HTMLElementTagNameMap[Tag] {
	const element = Object.assign(document.createElement(tag), properties);
	element.append(...children.filter(child => child !== null));
	return element;
}

/** A click that opens its link here: not in another tab, and not handled already. */
export const opensHere = (event: MouseEvent): boolean => !event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** Whether motion is unwanted. */
export const still = matchMedia('(prefers-reduced-motion: reduce)');
