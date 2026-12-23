package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

public final class Loudspeaker implements SoundPlayer.Opener {
	public Loudspeaker(Context context) {
	}

	public static int rate(Context context) {
		throw new UnsupportedOperationException();
	}
}
