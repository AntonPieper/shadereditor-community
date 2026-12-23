package de.markusfisch.android.shadereditor.project;

import java.io.IOException;

/** Hands on the app's Sharing, which only its own package may ask. */
public final class ShaderFiles {
	private ShaderFiles() {
	}

	public static Sharing of(ProjectStore files, ProjectPath entry, Builtins builtins) throws IOException {
		return Sharing.of(files, entry, entry, builtins);
	}

	public static boolean isManifest(String path) {
		return Sharing.isManifest(path);
	}
}
