package de.markusfisch.android.shadereditor.project;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * In place of the app's, which keeps a shader's state on the phone's storage: a page keeps nothing, so what a
 * shader keeps (`keep=`) lives as long as it runs, and the build shares no state. Only what the engine's Keep and the
 * loader's Sharing name of it is here.
 */
public final class KeptStore {
	public record Value(String content, int length) {
		/** The app names bytes by their checksum, to find them on the storage; here nothing looks for them. */
		public static Value of(byte[] bytes) {
			return new Value(Integer.toHexString(java.util.Arrays.hashCode(bytes)), bytes.length);
		}
	}

	public record State(int number, String name, long written) {
	}

	public record Kept(Map<String, Value> values, boolean damaged) {
	}

	public interface Bytes {
		byte[] of(Value value);
	}

	static byte[] serialize(Map<String, Value> values) {
		throw new UnsupportedOperationException();
	}

	/** Files of a page are never renamed. */
	public static <T> Map<String, T> renamed(Map<String, T> values, ProjectPath from, ProjectPath to) {
		return new LinkedHashMap<>(values);
	}

	public static ProjectPath renamed(ProjectPath file, ProjectPath from, ProjectPath to) {
		return file;
	}
}
