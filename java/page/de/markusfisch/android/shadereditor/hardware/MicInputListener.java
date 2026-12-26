package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import site.Phone;

/** In place of the app's, which needs AudioRecord and a thread: the page says what it hears (Phone.heard). */
public final class MicInputListener extends AbstractListener {
	public static final int SAMPLES = site.AppNumbers.MICROPHONE_SAMPLES;

	public interface Opener {
		Phone phone();

		/** Whether it is to read what the computer plays. */
		default boolean isPlayback() {
			return false;
		}
	}

	private final Phone phone;
	private final boolean isPlayback;
	private final SoundRing ring = new SoundRing();
	private boolean isRecording;

	public static Opener device(Context context) {
		return () -> (Phone) context;
	}

	public MicInputListener(Opener opener) {
		super(null, 1);
		phone = opener.phone();
		isPlayback = opener.isPlayback();
	}

	public SoundRing ring() {
		return ring;
	}

	public void heard(float[] samples) {
		publish(new float[]{ring.put(samples)});
	}

	public boolean register() {
		if (!isRecording) {
			isRecording = true;
			phone.listen(this, isPlayback);
		}
		return true;
	}

	@Override
	public void unregister() {
		if (isRecording) {
			isRecording = false;
			phone.stopListening(this);
		}
	}

	@Override
	public boolean resume() {
		return register();
	}

	public void end() {
		unregister();
	}

	/** The browser asks; a refusal is silence. */
	public boolean isAllowed() {
		return true;
	}

	public boolean failedToOpen() {
		return false;
	}

	public boolean isRecording() {
		return isRecording;
	}
}
