package android.content;

public abstract class Intent {
	public static final String ACTION_BATTERY_CHANGED = "android.intent.action.BATTERY_CHANGED";

	public String getAction() {
		return null;
	}

	public abstract int getIntExtra(String name, int otherwise);
}
