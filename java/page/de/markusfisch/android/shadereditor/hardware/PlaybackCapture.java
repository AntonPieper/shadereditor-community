package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import site.Phone;

/** A page does not hear what the computer plays: its microphone stands in, which the page says. */
public final class PlaybackCapture implements MicInputListener.Opener {
	private final Phone phone;

	public PlaybackCapture(Context context) {
		phone = (Phone) context;
	}

	@Override
	public Phone phone() {
		return phone;
	}

	@Override
	public boolean isPlayback() {
		return true;
	}
}
