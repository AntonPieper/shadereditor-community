package de.markusfisch.android.shadereditor.hardware;

/** In place of the app's, whose threads a page does not have (gallery/sound.ts plays): what it does to the samples. */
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

	private final int rate;
	private SoundGuard guard;

	public SoundPlayer(int rate) {
		this.rate = rate;
		restart();
	}

	/** Nothing stays of what was heard before. */
	public void restart() {
		guard = new SoundGuard(rate);
	}

	/** Pairs of left and right, a block at a time. */
	public void guard(float[] block) {
		guard.run(block);
	}
}
