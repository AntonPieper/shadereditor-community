package de.markusfisch.android.shadereditor.hardware;

public final class SoundPlayer {
	public enum Loss {
		APP,
		FAILED
	}

	public interface Opener {
	}

	public interface Tap {
		void written(long place, short[] pairs);
	}
}
