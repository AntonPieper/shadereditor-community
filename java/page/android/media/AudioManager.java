package android.media;

import android.os.Handler;

import java.util.List;

/** No page knows the volume of its device: it is half of the most. */
public final class AudioManager {
	public static final int STREAM_MUSIC = 3;

	public abstract static class AudioRecordingCallback {
		public void onRecordingConfigChanged(List<AudioRecordingConfiguration> configurations) {
		}
	}

	public int getStreamMaxVolume(int stream) {
		return 2;
	}

	public int getStreamVolume(int stream) {
		return 1;
	}

	/** No page knows whether something else plays. */
	public boolean isMusicActive() {
		return false;
	}

	// For Android 7 and later, which Build says this is not.

	public native void registerAudioRecordingCallback(AudioRecordingCallback callback, Handler handler);

	public native void unregisterAudioRecordingCallback(AudioRecordingCallback callback);
}
