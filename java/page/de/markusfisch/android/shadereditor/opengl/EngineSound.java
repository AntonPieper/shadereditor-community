package de.markusfisch.android.shadereditor.opengl;

import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

import de.markusfisch.android.shadereditor.hardware.SoundPlayer;
import de.markusfisch.android.shadereditor.project.ProjectDiagnostic;

/**
 * In place of the app's, which makes a shader's sound on threads that wait for each other and for a loudspeaker, and in
 * a context of its own: a page has none of these, so the sound is not made. `soundSample` goes on with the picture's
 * time, as in the app while nobody listens; a pass that reads the sound reads silence.
 */
final class EngineSound implements SoundTexture.Samples {
	private final EngineHost host;
	private boolean hasSound;
	private double sample;

	EngineSound(EngineHost host, EngineInputs inputs, SoundContext.Factory contexts, Runnable told,
			Consumer<SoundPlayer.Loss> silenced) {
		this.host = host;
	}

	// The copies of the passes a sound reads are nobody's: never wanted, the picture reads nothing back for them.
	void show(PlanShader shader, boolean samePicture, PassCopies copies) {
		hasSound = shader.preparation().plan().sound() != null;
		sample = 0;
	}

	void end() {
		hasSound = false;
	}

	void lost() {
		end();
	}

	void restart() {
		sample = 0;
	}

	int position() {
		return (int) ((long) sample & Integer.MAX_VALUE);
	}

	void goOnAt(int sample) {
		this.sample = sample;
	}

	int heard(Playback.Draw draw, float timeDelta) {
		if (hasSound && draw == Playback.Draw.FRAME) {
			sample += timeDelta * (double) host.soundRate();
		}
		return position();
	}

	@Override
	public long newest(float[] left, float[] right) {
		Arrays.fill(left, 0f);
		Arrays.fill(right, 0f);
		return 0;
	}

	void setAudible(boolean isAudible) {
	}

	void setRead(boolean isRead) {
	}

	void setPaused(boolean isPaused) {
	}

	void setHidden(boolean isHidden) {
	}

	/** No sound of its own is heard, so there is nothing to report of it. */
	Boolean runs() {
		return null;
	}

	boolean takeOpened() {
		return false;
	}

	void rest(boolean stands, boolean isPaused) {
	}

	void applyTuning() {
	}

	boolean hearsTouch() {
		return false;
	}

	boolean takeKnown() {
		return false;
	}

	boolean takeFresh() {
		return false;
	}

	List<ProjectDiagnostic> problems() {
		return List.of();
	}
}
