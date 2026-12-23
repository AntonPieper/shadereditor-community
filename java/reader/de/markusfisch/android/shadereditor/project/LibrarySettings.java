package de.markusfisch.android.shadereditor.project;

import java.util.Map;

/** In place of the app's, which it keeps in files: Sharing names it for a ZIP of its own, which the build does not take. */
final class LibrarySettings {
	record State(Map<String, Float> qualities, ProjectPath template) {
	}

	float quality(ProjectPath path) {
		throw new UnsupportedOperationException();
	}
}
