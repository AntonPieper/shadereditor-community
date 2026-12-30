package org.teavm.classlib.java.util.concurrent;

/**
 * TeaVM has none, and the engine's kept worlds wait with one for their pages. A page has one thread, on which work is
 * done when it is asked for, so whoever waits finds it done.
 */
public class TCountDownLatch {
	private long count;

	public TCountDownLatch(int count) {
		this.count = count;
	}

	public void countDown() {
		if (count > 0) --count;
	}

	public void await() {
		if (count > 0) throw new IllegalStateException("a page has no other thread to wait for");
	}
}
