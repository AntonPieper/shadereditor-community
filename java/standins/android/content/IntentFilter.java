package android.content;

public final class IntentFilter {
	private final String first;

	public IntentFilter(String action) {
		first = action;
	}

	public void addAction(String action) {
	}

	/** The action it was made with. */
	public String getAction(int index) {
		return first;
	}
}
