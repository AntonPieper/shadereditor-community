package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

public final class MicInputListener extends AbstractListener {
	public interface Opener {
	}

	public static Opener device(Context context) {
		throw new UnsupportedOperationException();
	}

	public MicInputListener(Opener opener) {
		super(null, 1);
	}

	public SoundRing ring() {
		throw new UnsupportedOperationException();
	}

	public boolean register() {
		throw new UnsupportedOperationException();
	}

	public void end() {
		throw new UnsupportedOperationException();
	}

	public boolean isAllowed() {
		throw new UnsupportedOperationException();
	}

	public boolean failedToOpen() {
		throw new UnsupportedOperationException();
	}

	public boolean isRecording() {
		throw new UnsupportedOperationException();
	}
}
