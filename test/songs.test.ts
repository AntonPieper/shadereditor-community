// A song, which has no plan, and lists of the phone, which a page has none of.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { Chrome } from '../build/chrome.ts';
import { groupsOf } from '../build/groups.ts';
import { Loader } from '../build/loader.ts';
import { loadShader } from '../build/project.ts';
import { Sandbox } from '../build/sandbox.ts';
import { skip, tmp } from './helpers.ts';
import fs from 'node:fs';
import path from 'node:path';

const loader = new Loader();
const chrome = new Chrome();
after(() => {
	loader.close();
	chrome.close();
});

async function opened(files: Record<string, string | Buffer>): Promise<object> {
	const dir = tmp('community-songs-');
	for (const [rel, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, rel), content);
	const shader = await loadShader(loader, new Sandbox(dir), 'main.frag');
	if (shader.errors) assert.fail(JSON.stringify(shader.errors));
	return await chrome.call('open', { job: shader.job, at: 0, rate: 10, latest: 25_000, script: null, sizes: [[32, 32]] }) as object;
}

test('a shader with a song is read and draws', { skip }, async () => {
	const song = Buffer.alloc(1068);
	song.write('RIFF');
	song.writeUInt32LE(1060, 4);
	song.write('WAVEfmt ', 8);
	song.writeUInt32LE(16, 16);
	song.writeUInt16LE(1, 20);
	song.writeUInt16LE(1, 22);
	song.writeUInt32LE(44100, 24);
	song.writeUInt32LE(88200, 28);
	song.writeUInt16LE(2, 32);
	song.writeUInt16LE(16, 34);
	song.write('data', 36);
	song.writeUInt32LE(1024, 40);
	assert.ok(!('refusals' in await opened({
		'main.frag': 'precision highp float;\n#pragma se sound "song.wav"\nuniform highp sampler2D soundSamples;\nvoid main() { gl_FragColor = texture2D(soundSamples, vec2(0.5)) + vec4(gl_FragCoord.xy / 32.0, 0.0, 1.0); }\n',
		'song.wav': song,
	})));
});

test('a shader that reads the weather, the battery\'s current and the exposures of a camera draws without them', { skip }, async () => {
	assert.ok(!('refusals' in await opened({
		'main.frag': '#version 300 es\nprecision highp float;\nuniform vec4 batteryReadings[4];\nuniform int batteryReadingCount;\nuniform vec4 gyroscopeUncalibratedReadings[4];\nuniform int gyroscopeUncalibratedReadingCount;\nuniform vec4 cameraBackExposures[4];\nuniform int cameraBackExposureCount;\nuniform float weatherRain;\nuniform vec3 location;\nuniform int screenLocked;\nout vec4 c;\nvoid main() { c = vec4(batteryReadings[0].x + gyroscopeUncalibratedReadings[0].x + cameraBackExposures[0].x + weatherRain + location.x + float(batteryReadingCount + gyroscopeUncalibratedReadingCount + cameraBackExposureCount + screenLocked)); }\n',
	})));
});

test('notifications, the battery and the weather are of the phone', () => {
	for (const use of ['input notificationEvents', 'input batteryReadings', 'weatherRain', 'location']) assert.deepEqual(groupsOf(new Set([use]), 1), ['phone']);
});
