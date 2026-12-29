package de.markusfisch.android.shadereditor.project;

/** In place of the app's, which holds a library's update that waits to be decided: a page has none, so no file is its copy. */
final class HalfUpdate {
	static ProjectPath copyOf(ProjectPath path) {
		return null;
	}

	static ProjectPath target(ProjectPath path) {
		return path;
	}
}
