package de.markusfisch.android.shadereditor.project;

/** In place of the app's, which changes files: a page has none to change. This is what the app's ProjectFiles and StoreProblem name of it. */
public interface ProjectStore {
	enum Refusal { FAILED }

	interface Change {
	}

	record Refused(Refusal refusal, Said said) implements Change {
	}
}
