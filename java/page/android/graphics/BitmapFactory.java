package android.graphics;

import java.util.HashMap;
import java.util.Map;

/** The browser decodes a shader's pictures before the shader starts; here they are asked for. */
public final class BitmapFactory {
	public static final class Options {
		public boolean inJustDecodeBounds;
		public boolean inPremultiplied;
		public boolean inScaled;
		public Bitmap.Config inPreferredConfig;
		public int outWidth;
		public int outHeight;
	}

	/** By the bytes that stand for their files. */
	private static final Map<byte[], Bitmap> PICTURES = new HashMap<>();

	public static void add(Map<byte[], Bitmap> decoded) {
		PICTURES.putAll(decoded);
	}

	public static void remove(Map<byte[], Bitmap> decoded) {
		PICTURES.keySet().removeAll(decoded.keySet());
	}

	public static Bitmap decodeByteArray(byte[] bytes, int offset, int length, Options options) {
		Bitmap picture = PICTURES.get(bytes);
		options.outWidth = picture == null ? -1 : picture.getWidth();
		options.outHeight = picture == null ? -1 : picture.getHeight();
		return options.inJustDecodeBounds ? null : picture;
	}
}
