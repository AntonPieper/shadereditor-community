package org.teavm.classlib.java.util.concurrent;

import java.util.concurrent.ExecutionException;

public interface TFuture<T> {
	T get() throws InterruptedException, ExecutionException;
}
