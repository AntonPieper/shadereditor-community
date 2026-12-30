package org.teavm.classlib.java.lang;

/**
 * TeaVM's has no maxMemory. The engine packs the land that left a world's window into a quarter of it, 64 MB at most,
 * and holds up to a quarter as much again unpacked. A page is told of no limit, so here is one that gives it the 64 MB.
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
