package de.markusfisch.android.shadereditor.opengl;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import de.markusfisch.android.shadereditor.project.ProjectFiles;
import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.SourceLocation;

/**
 * The text a phone's driver gets, as a browser's gets it. A camera is an ordinary texture there, so
 * nothing in it is external. And the files of runs/ have had a blank line for every #include and one
 * for the end of each included file since they exist, which the app leaves out: they keep them.
 */
final class BrowserText {
	private static final Pattern EXTERNAL_SAMPLER = Pattern.compile("\\bsamplerExternalOES\\b");
	private static final Pattern EXTERNAL_EXTENSION = Pattern.compile(
			"^\\s*#\\s*extension\\s+GL_OES_EGL_image_external\\w*.*$");

	private final Map<ProjectPath, ProjectFiles.Content> files;
	private final StringBuilder source = new StringBuilder();
	/** The lines in stretches that follow each other in a file: its name, the first line, how many. */
	private final List<Object> places = new ArrayList<>();
	/** The #include lines that lead to the line before, the outermost first. */
	private List<SourceLocation> path = List.of();
	private SourceLocation last;
	private String lastFile;
	private int lastLine;
	private int stretch;

	BrowserText(PlanSource compiled, Map<ProjectPath, ProjectFiles.Content> files) {
		this.files = files;
		String[] lines = compiled.fragment().split("\n", -1);
		List<SourceLocation> map = compiled.sourceMap().lines();
		for (int i = 0; i < map.size(); ++i) {
			SourceLocation at = map.get(i);
			boolean isExtension = EXTERNAL_EXTENSION.matcher(lines[i]).matches();
			if (at.isGenerated()) {
				if (!isExtension) {
					add(lines[i], null, 0);
				}
				continue;
			}
			follow(at);
			String text = isExtension ? "" : EXTERNAL_SAMPLER.matcher(lines[i]).replaceAll("sampler2D");
			add(text, at.file().toString(), at.line());
			last = at;
		}
		leave(0);
		// Behind the end of its last line a file has an empty one, where a driver misses what is not closed.
		if (endsItsLastLine(last.file())) {
			add("", last.file().toString(), last.line() + 1);
		}
		source.setLength(source.length() - 1);
		endStretch();
	}

	String source() {
		return source.toString();
	}

	List<Object> places() {
		return places;
	}

	/** The blank lines between the line before and this one: the ends of files, and #include lines. */
	private void follow(SourceLocation at) {
		if (last != null && last.includedFrom() == at.includedFrom()) {
			return;
		}
		LinkedList<SourceLocation> to = new LinkedList<>();
		for (SourceLocation site = at.includedFrom(); site != null; site = site.includedFrom()) {
			to.addFirst(site);
		}
		int common = 0;
		while (common < path.size() && common < to.size() && path.get(common).equals(to.get(common))) {
			++common;
		}
		leave(common);
		for (SourceLocation site : to.subList(common, to.size())) {
			add("", site.file().toString(), site.line());
		}
		path = to;
	}

	private void leave(int depth) {
		for (int i = path.size(); i > depth; --i) {
			if (endsItsLastLine(last.file())) {
				add("", last.file().toString(), last.line() + 1);
			}
			last = path.get(i - 1);
		}
	}

	private boolean endsItsLastLine(ProjectPath file) {
		byte[] bytes = files.get(file).bytes();
		byte end = bytes[bytes.length - 1];
		return end == '\n' || end == '\r';
	}

	private void add(String text, String file, int line) {
		source.append(text).append('\n');
		boolean follows = stretch > 0 && file != null && file.equals(lastFile) && line == lastLine + 1;
		if (!follows) {
			endStretch();
		}
		++stretch;
		lastFile = file;
		lastLine = line;
	}

	private void endStretch() {
		if (stretch > 0) {
			places.add(Arrays.asList(lastFile, lastLine - stretch + 1, stretch));
		}
		stretch = 0;
	}
}
