package android.system;

/** Never thrown here; the app's words about the system's files name it. */
public final class ErrnoException extends Exception {
	public final int errno = 0;
}
