// GLSL without its comments, so that directives and names are looked for in code only.

export interface GlslLine {
	/** As the author wrote it. */
	raw: string;
	/** With every comment turned into as many blanks. */
	code: string;
	/** The line before ends with a backslash and goes on in this one. */
	continued: boolean;
}

export function glslLines(text: string): GlslLine[] {
	const lines: GlslLine[] = [];
	let inBlock = false;
	let continued = false;
	for (const raw of text.split('\n')) {
		const blanked = blankComments(raw, inBlock);
		inBlock = blanked.inBlock;
		lines.push({ raw, code: blanked.code, continued });
		continued = goesOn(raw);
	}
	return lines;
}

/** One line with its comments blanked; `inBlock` is whether a block comment is open before it, and after it. */
function blankComments(line: string, inBlock: boolean): { code: string; inBlock: boolean } {
	let code = '';
	while (code.length < line.length) {
		const at = code.length;
		if (inBlock) {
			const end = line.indexOf('*/', at);
			const next = end < 0 ? line.length : end + 2;
			code += ' '.repeat(next - at);
			inBlock = end < 0;
		} else if (line.startsWith('//', at)) {
			code += ' '.repeat(line.length - at);
		} else if (line.startsWith('/*', at)) {
			code += '  ';
			inBlock = true;
		} else {
			code += line.charAt(at);
		}
	}
	return { code, inBlock };
}

/** Blanks may follow the backslash, except in a line comment. */
function goesOn(line: string): boolean {
	const isComment = /^\s*\/\//.test(line);
	return isComment ? line.endsWith('\\') : /\\\s*$/.test(line);
}
