package de.markusfisch.android.shadereditor.receiver;

import android.content.Intent;
import android.os.BatteryManager;

/** The app's has the settings and the wallpaper in it. */
public final class BatteryLevelReceiver {
	public static boolean isPowerConnected(Intent intent) {
		int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
		return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
	}
}
