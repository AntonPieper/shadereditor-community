package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import androidx.lifecycle.LifecycleOwner;

public final class CameraListener {
	public CameraListener(int texture, int facing, int width, int height, int rotation, Context context) {
	}

	public void register(LifecycleOwner owner, Runnable requestPermission) {
		throw new UnsupportedOperationException();
	}

	public void permissionGranted() {
		throw new UnsupportedOperationException();
	}

	public void unregister() {
		throw new UnsupportedOperationException();
	}

	public void update() {
		throw new UnsupportedOperationException();
	}

	public void fail(String message) {
		throw new UnsupportedOperationException();
	}

	public String takeFailure() {
		throw new UnsupportedOperationException();
	}

	public boolean getOrientation(float[] matrix, float[] addent) {
		throw new UnsupportedOperationException();
	}
}
