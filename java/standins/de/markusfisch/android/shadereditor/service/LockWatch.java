package de.markusfisch.android.shadereditor.service;

/** In place of the app's, which asks the phone whether it is locked: neither the build nor a page has a lock screen. */
public final class LockWatch {
	public void add(Runnable told) {
	}

	public void remove(Runnable told) {
	}

	public boolean isLocked() {
		return false;
	}

	public void ask() {
	}
}
