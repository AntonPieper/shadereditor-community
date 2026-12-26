package android.content.res;

public abstract class Resources {
	public abstract Configuration getConfiguration();

	/** The app's words for a kept state that does not open; a page has none. */
	public String getString(int id, Object... arguments) {
		return "";
	}
}
