package android.content;

import android.content.res.Resources;

public abstract class Context {
	public static final String AUDIO_SERVICE = "audio";
	public static final String BATTERY_SERVICE = "batterymanager";
	public static final String DISPLAY_SERVICE = "display";
	public static final String SENSOR_SERVICE = "sensor";

	public ContentResolver getContentResolver() {
		return new ContentResolver();
	}

	public abstract Resources getResources();

	public abstract Object getSystemService(String name);

	public abstract Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter);

	public abstract void unregisterReceiver(BroadcastReceiver receiver);

	public abstract void registerComponentCallbacks(ComponentCallbacks callbacks);

	public abstract void unregisterComponentCallbacks(ComponentCallbacks callbacks);
}
