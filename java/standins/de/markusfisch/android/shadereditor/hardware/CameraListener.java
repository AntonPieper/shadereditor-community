package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import androidx.lifecycle.LifecycleOwner;

import de.markusfisch.android.shadereditor.project.Said;

public final class CameraListener {
	public interface Rows {
		void row(long stamp, float seconds, float iso);
	}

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

	public boolean update() {
		throw new UnsupportedOperationException();
	}

	public boolean takeFresh() {
		throw new UnsupportedOperationException();
	}

	public int takeExposures(boolean last, Rows rows) {
		throw new UnsupportedOperationException();
	}

	public void setOnPicture(Runnable onPicture) {
		throw new UnsupportedOperationException();
	}

	public void setResting(boolean rest) {
		throw new UnsupportedOperationException();
	}

	public boolean hasPermission() {
		throw new UnsupportedOperationException();
	}

	public boolean takeOpened() {
		throw new UnsupportedOperationException();
	}

	public void fail(Said said) {
		throw new UnsupportedOperationException();
	}

	public Said takeFailure() {
		throw new UnsupportedOperationException();
	}

	public boolean getOrientation(float[] matrix, float[] addent) {
		throw new UnsupportedOperationException();
	}
}
