package de.markusfisch.android.shadereditor.graphics;

import android.graphics.Bitmap;

import java.nio.ByteBuffer;

/** The app's thumbnails, which a page never asks for: TeaVM refuses to build one that does. */
public final class BitmapEditor {
	public static native byte[] encodeAsPng(Bitmap bitmap);

	public static native ByteBuffer createRgbaBuffer(Bitmap bitmap, boolean isFlipped);
}
