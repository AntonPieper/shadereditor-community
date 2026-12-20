// How full the battery is and whether it is charged, where the browser says it: Chromium.
import type { AppEngine } from '../engine.ts';
import type { Source } from '../senses.ts';

interface Battery extends EventTarget { level: number; charging: boolean }

export async function open(engine: AppEngine): Promise<Source> {
	const battery = await (navigator as Navigator & { getBattery(): Promise<Battery> }).getBattery();
	const tell = (): void => engine.battery(Math.round(battery.level * 100), battery.charging);
	const types = ['levelchange', 'chargingchange'];
	for (const type of types) battery.addEventListener(type, tell);
	tell();
	return { close: () => types.forEach(type => battery.removeEventListener(type, tell)) };
}
