package de.markusfisch.android.shadereditor.project;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.Set;

/**
 * In place of the app's, a state of a shader that travels in its ZIP: here none does, and what a ZIP has of one is
 * a hidden file, as to an app that does not know it.
 */
public final class SharedState {
	static final String FOLDER = ".shadereditor/state/";
	static final String ENTRY = FOLDER + "entry";
	static final String LIST = FOLDER + "list";
	static final String NAME = FOLDER + "name";
	static final String SHOT = FOLDER + "shot";

	public record Outgoing(Map<String, KeptStore.Value> values, String name, byte[] shot) {
		byte[] picture(KeptStore.Value value) throws IOException {
			throw new UnsupportedOperationException();
		}
	}

	/** Takes none out of a ZIP. */
	static final class Parts {
		Parts(File folder) {
		}

		boolean take(String name, InputStream in, Copy copy) {
			return false;
		}

		SharedState state(Set<ProjectPath> files) {
			return null;
		}
	}

	interface Copy {
		void to(InputStream in, OutputStream out) throws Exception;
	}

	static String called(String name) {
		throw new UnsupportedOperationException();
	}
}
