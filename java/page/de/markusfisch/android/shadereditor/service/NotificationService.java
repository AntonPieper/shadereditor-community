package de.markusfisch.android.shadereditor.service;

import android.content.Context;

import site.Phone;

/** A page sees no notifications: there are none, and the last one came an hour before the shader was opened. */
public final class NotificationService {
	public static final String ACCESS = "enabled_notification_listeners";
	private static final long HOUR = 3600000;
	private static long last;

	public static boolean isPermissionRequired(Context context) {
		last = (long) ((Phone) context).page.wallClock() - HOUR;
		return false;
	}

	public static void addListener(Runnable listener) {
	}

	public static void removeListener(Runnable listener) {
	}

	public static int getCount() {
		return 0;
	}

	public static Long getLastNotificationTime() {
		return last;
	}
}
