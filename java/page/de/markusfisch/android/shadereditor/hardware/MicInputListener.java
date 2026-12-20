package de.markusfisch.android.shadereditor.hardware;

import android.content.Context;

import site.Phone;

/** In place of the app's, which needs AudioRecord: the page says how loud it is (Phone.heard). */
public final class MicInputListener extends AbstractListener {
	private final Phone phone;
	private boolean isRecording;

	public MicInputListener(Context context) {
		super(null, 1);
		phone = (Phone) context;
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

	public boolean isRecording() {
		return isRecording;
	}
}
