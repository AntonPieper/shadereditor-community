package de.markusfisch.android.shadereditor.git;

import java.io.File;

import de.markusfisch.android.shadereditor.project.ProjectPath;

/** The app's git: the build writes no files through it. */
public final class GitFeature {
	public static boolean isMerging(File root, ProjectPath path) {
		return false;
	}

	public static String undecided(File root, ProjectPath path) {
		return null;
	}
}
