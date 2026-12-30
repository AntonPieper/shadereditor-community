package org.teavm.classlib.java.lang;

/**
 * TeaVM's has no maxMemory, of a quarter of which (64 MB at most) the engine holds the land that left a world's window.
 * A page is told of no limit, so here is what gives the engine its 64 MB.
 */
public class TRuntime extends TObject {
	private static final TRuntime INSTANCE = new TRuntime();

	public static TRuntime getRuntime() {
		return INSTANCE;
	}

	public long maxMemory() {
		return 1L << 30;
	}
}
