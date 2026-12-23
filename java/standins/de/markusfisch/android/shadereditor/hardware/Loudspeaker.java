package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

public final class Loudspeaker implements SoundPlayer.Opener {
	public Loudspeaker(Context context) {
	}

	public static int rate(Context context) {
		throw new UnsupportedOperationException();
	}

	@Override
	public int rate() {
		throw new UnsupportedOperationException();
	}

	@Override
	public SoundPlayer.Speaker open(Runnable lost) {
		throw new UnsupportedOperationException();
	}
}
