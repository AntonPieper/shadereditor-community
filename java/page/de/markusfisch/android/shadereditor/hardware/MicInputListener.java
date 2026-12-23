package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import site.Phone;

/** In place of the app's, which needs AudioRecord and a thread: the page says what it hears (Phone.heard). */
public final class MicInputListener extends AbstractListener {
	public static final int SAMPLES = 2048;

	public interface Opener {
		Phone phone();
	}

	private final Phone phone;
	/** The page tells all the newest samples at once; micAmplitude is the mean of them. */
	private final SoundRing ring = new SoundRing(2 * SAMPLES, SAMPLES);
	private boolean isRecording;

	public static Opener device(Context context) {
		return () -> (Phone) context;
	}

	public MicInputListener(Opener opener) {
		super(null, 1);
		phone = opener.phone();
	}

	public SoundRing ring() {
		return ring;
	}

	public void heard(float[] samples) {
		short[] block = new short[samples.length];
		for (int i = 0; i < block.length; ++i) {
			block[i] = (short) (Math.max(-1f, Math.min(1f, samples[i])) * Short.MAX_VALUE);
		}
		publish(new float[]{ring.append(block, block.length)});
	}

	public boolean register() {
		if (!isRecording) {
			isRecording = true;
			phone.listen(this);
		}
		return true;
	}

	@Override
	public void unregister() {
		if (isRecording) {
			isRecording = false;
			phone.stopListening();
		}
	}

	@Override
	public boolean resume() {
		return register();
	}

	public void end() {
		unregister();
	}

	public boolean isRecording() {
		return isRecording;
	}
}
