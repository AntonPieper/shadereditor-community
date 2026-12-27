package android.content;

public abstract class Intent {
	public static final String ACTION_BATTERY_CHANGED = "android.intent.action.BATTERY_CHANGED";

	public static final String ACTION_USER_PRESENT = "android.intent.action.USER_PRESENT";
	public static final String ACTION_SCREEN_ON = "android.intent.action.SCREEN_ON";
	public static final String ACTION_SCREEN_OFF = "android.intent.action.SCREEN_OFF";

	public String getAction() {
		return null;
	}

	public abstract int getIntExtra(String name, int otherwise);
}
