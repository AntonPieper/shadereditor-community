package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import androidx.lifecycle.LifecycleOwner;

import site.Page;
import site.Phone;

/** In place of the app's, which needs CameraX: the camera as a page has it, upright already. Whether it may be opened is the page's to ask. */
public final class CameraListener {
	private final Page page;
	private final int texture;
	private final boolean isFront;
	private final int width;
	private final int height;

	public CameraListener(int texture, int facing, int width, int height, int rotation, Context context) {
		this.texture = texture;
		this.isFront = facing == androidx.camera.core.CameraSelector.LENS_FACING_FRONT;
		this.width = width;
		this.height = height;
		page = ((Phone) context).page;
	}

	public void register(LifecycleOwner owner, Runnable requestPermission) {
		page.openCamera(isFront);
	}

	public void permissionGranted() {
	}

	public void unregister() {
		page.closeCamera();
	}

	public void update() {
		page.drawCamera(texture);
	}

	public void fail(String message) {
	}

	public String takeFailure() {
		return null;
	}

	public boolean getOrientation(float[] matrix, float[] addent) {
		int pictureWidth = page.cameraWidth();
		if (pictureWidth == 0) {
			return false;
		}
		CameraOrientation.compute(0, isFront, 0, pictureWidth, page.cameraHeight(), width, height, matrix, addent);
		return true;
	}
}
