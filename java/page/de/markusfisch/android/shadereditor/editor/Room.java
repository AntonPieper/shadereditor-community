package de.markusfisch.android.shadereditor.editor;

/** In place of the app's, which keeps the end of the heap for its main thread: a page has one thread and no such limit. */
public final class Room {
	/** As the app's. */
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
