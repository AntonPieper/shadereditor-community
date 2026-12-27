package de.markusfisch.android.shadereditor.hardware;

/** In place of the app's, which one thread fills while another reads it: a page has one, and always has all the newest samples. */
public final class SoundRing {
	private float[] samples = {};
	private long written;

	/** Returns the mean of their size, as the app takes it. */
	float put(float[] newest) {
		samples = newest;
		written += newest.length;
		float sum = 0f;
		for (float sample : newest) {
			sum += Math.abs(sample);
		}
		return newest.length == 0 ? 0f : sum / newest.length;
	}

	public long written() {
		return written;
	}

	/** The newest last, 0 before the first; and a number that is the same for the same samples. */
	public long newest(float[] target) {
		for (int i = 0, before = samples.length - target.length; i < target.length; ++i) {
			target[i] = before + i < 0 ? 0f : samples[before + i];
		}
		return written;
	}
}
