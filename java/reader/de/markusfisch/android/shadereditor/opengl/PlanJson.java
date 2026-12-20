package de.markusfisch.android.shadereditor.opengl;

import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.RenderPlan;
import de.markusfisch.android.shadereditor.project.SourceLocation;
import de.markusfisch.android.shadereditor.project.SourceMap;

/**
 * The app's plan as a file of runs/ has it: every record as an object with the names of its fields, whatever they
 * are in this commit of the app. PlanFile.java reads them back in a page.
 */
final class PlanJson {
	private PlanJson() {
	}

	static Object of(RenderPlan plan) {
		return json(plan);
	}

	private static Object json(Object value) {
		if (value instanceof SourceMap map) {
			return stretches(map);
		}
		if (value instanceof Record fields) {
			Map<String, Object> object = new LinkedHashMap<>();
			for (RecordComponent field : fields.getClass().getRecordComponents()) {
				try {
					object.put(field.getName(), json(field.getAccessor().invoke(fields)));
				} catch (ReflectiveOperationException e) {
					throw new IllegalStateException(e);
				}
			}
			return object;
		}
		if (value instanceof List<?> list) {
			List<Object> elements = new ArrayList<>();
			for (Object element : list) {
				elements.add(json(element));
			}
			return elements;
		}
		if (value instanceof Enum<?> word) {
			return word.name();
		}
		if (value instanceof ProjectPath path) {
			return path.toString();
		}
		if (value == null || value instanceof String || value instanceof Number || value instanceof Boolean) {
			return value;
		}
		throw new IllegalStateException("the plan has a " + value.getClass());
	}

	/** Lines that follow each other in a file, together. The app does not tell from where a file was included. */
	private static List<Object> stretches(SourceMap map) {
		List<Object> stretches = new ArrayList<>();
		List<SourceLocation> lines = map.lines();
		int start = 0;
		for (int i = 1; i <= lines.size(); ++i) {
			SourceLocation first = lines.get(start);
			if (i < lines.size() && follows(first, lines.get(i), i - start)) {
				continue;
			}
			Map<String, Object> stretch = new LinkedHashMap<>();
			stretch.put("file", json(first.file()));
			stretch.put("line", first.line());
			stretch.put("count", i - start);
			stretches.add(stretch);
			start = i;
		}
		return stretches;
	}

	private static boolean follows(SourceLocation first, SourceLocation line, int distance) {
		return first.isGenerated()
				? line.isGenerated()
				: first.file().equals(line.file()) && first.line() + distance == line.line();
	}
}
