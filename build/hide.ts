#!/usr/bin/env node
// node build/hide.ts hide|show --title "Report: anna/Rain" [--report address] [--file hidden.md] [--versions versions.json]
// Prints what happened, as one word (hide in hidden.ts).
import { parseArgs } from 'node:util';
import { hide } from './hidden.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { title: { type: 'string', default: '' }, report: { type: 'string' }, file: { type: 'string', default: 'hidden.md' }, versions: { type: 'string', default: 'versions.json' } } });
if (positionals[0] !== 'hide' && positionals[0] !== 'show') throw new Error('hide or show');
console.log(hide(positionals[0] === 'hide', values.title, values.report ?? null, values.file, values.versions));
