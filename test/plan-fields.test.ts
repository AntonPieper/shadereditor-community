// PlanFile.java hands each record of the plan all its fields. Where the app adds one and keeps the constructor of before,
// javac says nothing, and a page would draw without it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { DIST, javaTool, ours } from '../build/app.ts';
import { compileJava } from '../build/java.ts';
import { tmp } from './helpers.ts';

/** These two are made for the page, not read from the plan. */
const MADE = ['Preparation', 'ProjectFiles$Content'];
/** What a file of runs/ has of its own, beside the fields of the records. */
const OWN = ['pictures', 'path', 'pixels', 'values'];

test('a page reads every field of the plan', () => {
	const classes = tmp('community-plan-');
	const app = 'de/markusfisch/android/shadereditor/';
	const javap = (flag: string, name: string): string => execFileSync(javaTool('javap'), [flag, '-p', path.join(classes, `${name}.class`)], { encoding: 'utf8' });
	compileJava({ main: 'de.markusfisch.android.shadereditor.opengl.PlanFile', ours: ours('page', 'standins'), jars: [path.join(DIST, 'jars', '*')], to: classes });
	const code = javap('-c', `${app}opengl/PlanFile`);
	const names = new Set(OWN);
	const calls = [...code.matchAll(/Method (\S+)\."<init>":\((.*)\)V/g)];
	const records = calls.flatMap(([, name = '', given]) => {
		// Of a record, its fields stand at the end.
		const fields = name.startsWith(app) && !MADE.includes(name.slice(`${app}project/`.length)) && javap('-v', name).split('\nRecord:\n')[1]?.split(/\n(?=\S)/)[0];
		for (const [, field = ''] of (fields || '').matchAll(/^ {2}[^ ].* (\S+);$/gm)) names.add(field);
		return fields ? [{ name, given, has: [...fields.matchAll(/descriptor: (\S+)/g)].map(([, type]) => type).join('') }] : [];
	});
	assert.ok(records.length > 15, `${records.length} records`);
	for (const { name, given, has } of records) assert.equal(given, has, `PlanFile.java makes ${name} without all its fields`);
	assert.deepEqual([...code.matchAll(/\/\/ String (\S+)/g)].map(([, name = '']) => name).filter(name => !names.has(name)), [], 'PlanFile.java reads what no record has');
});
