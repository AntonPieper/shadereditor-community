package android.content;

import android.database.ContentObserver;
import android.net.Uri;

/** A page has no settings of a phone, so an observer of one hears nothing. */
public final class ContentResolver {
	public void registerContentObserver(Uri uri, boolean notifyForDescendants, ContentObserver observer) {
	}

	public void unregisterContentObserver(ContentObserver observer) {
	}
}
