package de.markusfisch.android.shadereditor.editor;

/**
 * In place of the app's, which keeps the end of Android's heap for the main thread. A page is one thread, and nothing
 * tells it how much is left: everything is made, and a browser that runs out ends it by itself.
 */
public final class Room {
	public interface Making<T> {
		T make();
	}

	public void take(int bytes) {
	}

	public static <T> T whole(long bytes, Making<T> making) {
		return making.make();
	}

	public static <T> T orElse(Making<T> making, T without) {
		return making.make();
	}
}
