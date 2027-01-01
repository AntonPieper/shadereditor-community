package de.markusfisch.android.shadereditor.app;

import de.markusfisch.android.shadereditor.service.LockWatch;

public final class ShaderEditorApp {
	public static final Preferences preferences = new Preferences();
	public static final LockWatch lockWatch = new LockWatch();

	public static final class Preferences {
		public int getSensorDelay() {
			throw new UnsupportedOperationException();
		}
	}
}
