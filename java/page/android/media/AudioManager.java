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

	// Who records beside the page it does not hear, so the microphone is never asked for again for that.

	public void registerAudioRecordingCallback(AudioRecordingCallback callback, Handler handler) {
	}

	public void unregisterAudioRecordingCallback(AudioRecordingCallback callback) {
	}
}
