package de.markusfisch.android.shadereditor.opengl;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.SourceLocation;
import de.markusfisch.android.shadereditor.project.SourceMap;

/**
 * The text a phone's driver gets, as a browser can compile it: a camera is an ordinary texture there.
 * Every line stays where it is.
 */
final class BrowserText {
	private static final Pattern EXTERNAL_SAMPLER = Pattern.compile("\\bsamplerExternalOES\\b");
	private static final Pattern EXTERNAL_EXTENSION = Pattern.compile(
			"^[ \\t]*#[ \\t]*extension[ \\t]+GL_OES_EGL_image_external\\w*[ \\t]*:[ \\t]*\\w+",
			Pattern.MULTILINE);

	private BrowserText() {
	}

	static String of(String fragment) {
		String text = EXTERNAL_EXTENSION.matcher(fragment).replaceAll("");
		return EXTERNAL_SAMPLER.matcher(text).replaceAll("sampler2D");
	}

	/** The lines in stretches that follow each other in a file: its name, the first line, how many. */
	static List<Object> places(SourceMap map) {
		List<Object> places = new ArrayList<>();
		List<SourceLocation> lines = map.lines();
		int start = 0;
		for (int i = 1; i <= lines.size(); ++i) {
			SourceLocation first = lines.get(start);
			if (i < lines.size() && follows(first, lines.get(i), i - start)) {
				continue;
			}
			ProjectPath file = first.file();
			places.add(Arrays.asList(file == null ? null : file.toString(), first.line(), i - start));
			start = i;
		}
		return places;
	}

	private static boolean follows(SourceLocation first, SourceLocation line, int distance) {
		return !first.isGenerated() && !line.isGenerated()
				&& first.file().equals(line.file())
				&& first.line() + distance == line.line();
	}
}
