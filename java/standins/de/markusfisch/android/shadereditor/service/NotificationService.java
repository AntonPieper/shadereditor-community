package de.markusfisch.android.shadereditor.service;

import android.content.Context;

public final class NotificationService {
	public static final String ACCESS = "enabled_notification_listeners";

	public static boolean isPermissionRequired(Context context) {
		throw new UnsupportedOperationException();
	}

	public static void addListener(Runnable listener) {
		throw new UnsupportedOperationException();
	}

	public static void removeListener(Runnable listener) {
		throw new UnsupportedOperationException();
	}

	public static int getCount() {
		throw new UnsupportedOperationException();
	}

	public static Long getLastNotificationTime() {
		throw new UnsupportedOperationException();
	}
}
