package de.markusfisch.android.shadereditor.service;

/** In place of the app's: a page sees no notifications, so no row ever comes. */
public final class NotificationList {
	public static final int MOST = 32;
	public static final int COMES = 1;
	public static final int THERE = 2;
	public static final int GOES = 3;

	public interface Listener {
		void row(int number, int what, int colour, boolean ongoing);

		void changed();
	}

	public static void add(Listener listener) {
	}

	public static void remove(Listener listener) {
	}

	public static void tellChanged() {
	}
}
