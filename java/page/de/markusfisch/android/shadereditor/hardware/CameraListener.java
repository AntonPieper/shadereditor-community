package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import androidx.lifecycle.LifecycleOwner;

import de.markusfisch.android.shadereditor.project.Said;

import site.Page;
import site.Phone;

/** In place of the app's, which needs CameraX: the camera as a page has it, upright already. Whether it may be opened is the page's to ask. */
public final class CameraListener {
	/** As the app's. */
	public interface Rows {
		void row(long stamp, float seconds, float iso);
	}

	private final Page page;
	private final int texture;
	private final boolean isFront;
	private final int width;
	private final int height;
	/** When the picture came whose exposure was not asked for yet, in nanoseconds; -1 for none. */
	private long came = -1;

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

	public boolean update() {
		page.drawCamera(texture);
		came = (long) (page.now() * 1e6);
		return true;
	}

	/** A page's video says no more than that it goes on: every frame has another picture. */
	public boolean takeFresh() {
		return true;
	}

	/** A browser does not say how long a picture was exposed: a row for each, as of a camera that tells nothing. */
	public int takeExposures(boolean last, Rows rows) {
		if (came >= 0) {
			rows.row(came, -1, -1);
			came = -1;
		}
		return 0;
	}

	/** The page asks for a frame on its own. */
	public void setOnPicture(Runnable onPicture) {
	}

	/** The page closes the camera when it is hidden (gallery/senses.ts); the engine never rests one here. */
	public void setResting(boolean rest) {
	}

	public boolean hasPermission() {
		return true;
	}

	public boolean takeOpened() {
		return false;
	}

	public void fail(Said said) {
	}

	public Said takeFailure() {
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
