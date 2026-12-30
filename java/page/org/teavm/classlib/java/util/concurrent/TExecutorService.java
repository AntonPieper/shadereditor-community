package org.teavm.classlib.java.util.concurrent;

import java.util.concurrent.Callable;
import java.util.concurrent.Executor;

/**
 * TeaVM's place for java.util.concurrent.ExecutorService, of which the engine's Keep names two methods for its thread
 * for the storage. A page has one thread and no storage, so work is done when it is asked for.
 */
public interface TExecutorService extends Executor {
	@Override
	void execute(Runnable work);

	<T> TFuture<T> submit(Callable<T> work);

	TFuture<?> submit(Runnable work);
}
