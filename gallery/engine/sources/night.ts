// nightMode: whether the browser is set to dark.
import type { Sense, Source } from '../sensing.ts';

export function open({ values }: Sense): Source {
	const dark = matchMedia('(prefers-color-scheme: dark)');
	const show = (): void => { values.nightMode = [dark.matches ? 1 : 0]; };
	dark.addEventListener('change', show);
	show();
	return { close: () => dark.removeEventListener('change', show) };
}
