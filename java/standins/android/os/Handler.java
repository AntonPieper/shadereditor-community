package android.os;

public final class Handler {
	public Handler(Looper looper) {
	}

	public Looper getLooper() {
		throw new UnsupportedOperationException();
	}

	public boolean post(Runnable work) {
		throw new UnsupportedOperationException();
	}

	public boolean postDelayed(Runnable work, long millis) {
		throw new UnsupportedOperationException();
	}

	public void removeCallbacks(Runnable work) {
		throw new UnsupportedOperationException();
	}
}
