package de.markusfisch.android.shadereditor.project;

/**
 * The app writes what somebody chose for a shader's controls into what it shares. Nobody chose anything for the
 * site, so every file is as its author wrote it. The app's class reaches all of the app's projects.
 */
public final class OwnNumbers {
	byte[] into(ProjectPath path, byte[] bytes) {
		return bytes;
	}
}
