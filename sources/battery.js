export async function open(engine) {
    const battery = await navigator.getBattery();
    const tell = () => engine.battery(Math.round(battery.level * 100), battery.charging);
    const types = ['levelchange', 'chargingchange'];
    for (const type of types)
        battery.addEventListener(type, tell);
    tell();
    return { close: () => types.forEach(type => battery.removeEventListener(type, tell)) };
}
