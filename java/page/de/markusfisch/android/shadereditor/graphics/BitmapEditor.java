package de.markusfisch.android.shadereditor.graphics;

import android.graphics.Bitmap;

import java.nio.ByteBuffer;
import java.nio.IntBuffer;

/** The app's thumbnails, which a page never asks for: TeaVM refuses to build one that does. */
public final class BitmapEditor {
	public static native byte[] encodeAsPng(Bitmap bitmap);

	/** As the file has them, which a page's Bitmap holds them in already. */
	public static int[] storedPixels(Bitmap bitmap) {
		int[] stored = new int[bitmap.getWidth() * bitmap.getHeight()];
		bitmap.copyPixelsToBuffer(IntBuffer.wrap(stored));
		return stored;
	}

	public static native ByteBuffer createRgbaBuffer(Bitmap bitmap, boolean isFlipped);
}
