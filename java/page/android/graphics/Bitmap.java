package android.graphics;

import java.io.OutputStream;
import java.nio.Buffer;
import java.nio.IntBuffer;

/** A picture that the browser decoded: the bytes red, green, blue, alpha of each pixel in an int, as the file has them. */
public final class Bitmap {
	public enum Config { ARGB_8888 }

	public enum CompressFormat { PNG, WEBP, WEBP_LOSSY }

	private final int width;
	private final int height;
	private final int[] pixels;

	public Bitmap(int width, int height, int[] pixels) {
		this.width = width;
		this.height = height;
		this.pixels = pixels;
	}

	public int getWidth() {
		return width;
	}

	public int getHeight() {
		return height;
	}

	public int getRowBytes() {
		return width * 4;
	}

	public Config getConfig() {
		return Config.ARGB_8888;
	}

	public void copyPixelsToBuffer(Buffer to) {
		((IntBuffer) to).put(pixels);
	}

	public void recycle() {
	}

	// What follows is for thumbnails and for pictures of other Configs. A page has neither.

	public void getPixels(int[] to, int offset, int stride, int x, int y, int width, int height) {
		throw new UnsupportedOperationException("getPixels");
	}

	public boolean compress(CompressFormat format, int quality, OutputStream out) {
		throw new UnsupportedOperationException("compress");
	}

	public static Bitmap createBitmap(int[] colors, int width, int height, Config config) {
		throw new UnsupportedOperationException("createBitmap");
	}
}
