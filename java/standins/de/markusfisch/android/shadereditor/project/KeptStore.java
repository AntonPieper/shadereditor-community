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

	/** Only a phone's storage runs full. */
	public static final class NoRoom extends java.io.IOException {
		public NoRoom(long bytes) {
		}
	}

	/** A state's pictures as they are held while it is sent. */
	public interface Pinned {
		byte[] bytes(Value value) throws java.io.IOException;
	}

	public interface Bytes {
		byte[] of(Value value);
	}

	/** What ends the name of what is shared between the states of a shader. */
	public static final String SHARED = "\nshared";

	public record Since(long now, long run, long stoodUntil, long handAt) {
		public static Since nothing() {
			return new Since(System.currentTimeMillis(), 0, 0, 0);
		}
	}

	/** A page keeps no earlier pictures: there are none. */
	public record Picture(int id, long when, long stood, boolean left, Map<String, Value> values) {
	}

	public static <T> Map<String, T> part(Map<String, T> values, boolean shared) {
		Map<String, T> part = new LinkedHashMap<>();
		for (Map.Entry<String, T> value : values.entrySet()) {
			if (value.getKey().endsWith(SHARED) == shared) {
				part.put(value.getKey(), value.getValue());
			}
		}
		return part;
	}

	static byte[] sealed(java.io.ByteArrayOutputStream content) {
		throw new UnsupportedOperationException();
	}

	static java.io.DataInputStream opened(byte[] file) throws java.io.IOException {
		throw new UnsupportedOperationException();
	}

	static byte[] serialize(Map<String, Value> values) {
		throw new UnsupportedOperationException();
	}

	public interface Places {
		ProjectPath of(ProjectPath file);
	}

	/** The pages of a world are pieces of a kept state, of which a page has none. */
	static boolean isContent(String content) {
		throw new UnsupportedOperationException();
	}

	/** Only a shared state is renamed, and none is shared here. */
	static String renamed(String name, Places at) {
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
