package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import site.Phone;

/** A page does not hear what the computer plays (PageEngine.hasPlayback). */
public final class PlaybackCapture implements MicInputListener.Opener {
	public PlaybackCapture(Context context) {
	}

	@Override
	public Phone phone() {
		throw new UnsupportedOperationException();
	}
}
