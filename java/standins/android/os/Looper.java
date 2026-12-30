package android.os;

public final class Looper {
	/** A page has one thread, and its Handler looks at no looper: the engine asks for one to hear of recordings. */
	public static Looper getMainLooper() {
		return null;
	}

	public void quitSafely() {
	}
}
