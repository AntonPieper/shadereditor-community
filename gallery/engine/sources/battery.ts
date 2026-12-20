// battery and powerConnected, where the browser has them: Chromium.
import type { Sense, Source } from '../sensing.ts';

interface Battery extends EventTarget { level: number; charging: boolean }

export async function open({ values }: Sense): Promise<Source> {
	const battery = await (navigator as Navigator & { getBattery(): Promise<Battery> }).getBattery();
	const show = (): void => {
		values.battery = [battery.level];
		values.powerConnected = [battery.charging ? 1 : 0];
	};
	const types = ['levelchange', 'chargingchange'];
	for (const type of types) battery.addEventListener(type, show);
	show();
	return { close: () => types.forEach(type => battery.removeEventListener(type, show)) };
}
