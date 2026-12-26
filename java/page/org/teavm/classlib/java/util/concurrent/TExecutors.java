package org.teavm.classlib.java.util.concurrent;

import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;

public final class TExecutors {
	private TExecutors() {
	}

	public static TExecutorService newSingleThreadExecutor(TThreadFactory factory) {
		return new TExecutorService() {
			@Override
			public void execute(Runnable work) {
				work.run();
			}

			@Override
			public TFuture<?> submit(Runnable work) {
				return submit(() -> {
					work.run();
					return null;
				});
			}

			@Override
			public <T> TFuture<T> submit(Callable<T> work) {
				try {
					T value = work.call();
					return () -> value;
				} catch (Exception e) {
					return () -> {
						throw new ExecutionException(e);
					};
				}
			}
		};
	}
}
