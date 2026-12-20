package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

public final class MicInputListener extends AbstractListener {
	public MicInputListener(Context context) {
		super(null, 1);
	}

	public boolean register() {
		throw new UnsupportedOperationException();
	}

	public boolean isRecording() {
		throw new UnsupportedOperationException();
	}
}
