package android.media;

import android.os.Handler;

import java.util.List;

public abstract class AudioManager {
	public static final int STREAM_MUSIC = 3;

	public abstract static class AudioRecordingCallback {
		public void onRecordingConfigChanged(List<AudioRecordingConfiguration> configurations) {
		}
	}

	public abstract int getStreamMaxVolume(int stream);

	public abstract int getStreamVolume(int stream);

	public abstract boolean isMusicActive();

	public abstract void registerAudioRecordingCallback(AudioRecordingCallback callback, Handler handler);

	public abstract void unregisterAudioRecordingCallback(AudioRecordingCallback callback);
}
