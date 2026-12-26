package org.teavm.classlib.java.util.concurrent;

/** TeaVM's library has no threads of an executor's: see TExecutors. */
public interface TThreadFactory {
	Thread newThread(Runnable runnable);
}
