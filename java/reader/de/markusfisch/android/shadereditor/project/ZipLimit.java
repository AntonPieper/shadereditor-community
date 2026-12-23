package de.markusfisch.android.shadereditor.project;

/** The most files of a ZIP the app opens, which only its own package may see. */
public final class ZipLimit {
	public static final int FILES = ZipProjectFiles.LIMITS.entries();

	private ZipLimit() {
	}
}
