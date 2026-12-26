package de.markusfisch.android.shadereditor.project;

import java.util.Map;

/** In place of the app's, which reaches all of its storage: LibraryAdding names what it writes with, and the build only asks it to look. */
public final class Library {
	static final class Copy implements ProjectStore {
		Copy(ProjectStore files, Map<ProjectPath, ProjectPath> places) {
			throw new UnsupportedOperationException();
		}

		@Override
		public Read read(ProjectPath path) {
			throw new UnsupportedOperationException();
		}

		void wrote(ProjectPath path) {
			throw new UnsupportedOperationException();
		}

		void relocate(ProjectPath from, ProjectPath to) {
			throw new UnsupportedOperationException();
		}

		Said undo() {
			throw new UnsupportedOperationException();
		}
	}
}
