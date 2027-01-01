package de.markusfisch.android.shadereditor.opengl;

import android.opengl.GLES20;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;

import de.markusfisch.android.shadereditor.hardware.SoundPlayer;
import de.markusfisch.android.shadereditor.project.HostDirective;
import de.markusfisch.android.shadereditor.project.Preparation;
import de.markusfisch.android.shadereditor.project.ProjectDiagnostic;
import site.Gl;
import site.Sound;

/**
 * In place of the app's and its SoundMaker, which draw a shader's sound on a thread that waits for the GPU and for the
 * loudspeaker. A page has one thread: gallery/sound.ts asks for a block when it needs one, and takes the samples when
 * the GPU has them. No build follows another here and no control moves, so nothing is faded over. Where the page plays
 * nothing, as in the build, no sound is made: `soundPosition` goes on with the picture's time, and `soundSamples` is silence.
 */
final class EngineSound implements SoundTexture.Samples {
	private static final int BLOCK = 256;
	/** As SoundMaker.AHEAD: what is known of every block long before it is heard. */
	private static final Set<String> AHEAD = Set.of("soundPosition", "soundRate", "time", "runtime", "second",
			"subsecond", "ftime", "frame", "timeDelta", "frameRate", "resolution", "startRandom", "wallpaperMode");

	private final PageEngine host;
	private final EngineInputs inputs;
	private final Runnable told;
	private final FrameInputs frame = new FrameInputs();
	/** The page's Gl reads into a buffer of its own. */
	private final ByteBuffer nowhere = ByteBuffer.allocateDirect(0);
	private Sound page;
	private Gl gl;
	private GlDevice device;
	private UniformSources sources;
	private SoundPlayer player;
	private TargetFormats formats;
	private PlanRuntime current;
	private ActiveBuiltins builtins;
	private boolean hasSound;
	private Boolean runs = false;
	private boolean isLost;
	private boolean isAudible;
	private boolean isRead;
	/** Where nothing is played. */
	private double sample;

	EngineSound(EngineHost host, EngineInputs inputs, SoundContext.Factory contexts, Runnable told,
			Consumer<SoundPlayer.Loss> silenced) {
		this.host = (PageEngine) host;
		this.inputs = inputs;
		this.told = told;
	}

	/**
	 * The picture's context is the one in use, before and after. One that is lost makes no objects, and what needs them
	 * throws: then there is no sound, and the picture goes on.
	 */
	private void inItsContext(Runnable work) {
		if (isLost) {
			return;
		}
		var before = GLES20.use(gl);
		try {
			work.run();
		} catch (RuntimeException thrown) {
			if (!gl.isContextLost()) {
				throw thrown;
			}
			isLost = true;
			sources.stop();
			builtins = null;
			current = null;
			runs = false;
			host.onSound(false);
		} finally {
			GLES20.use(before);
		}
	}

	void show(PlanShader shader, boolean samePicture, PassCopies copies) {
		var sound = shader.preparation().plan().sound();
		// A song the page does not play, as a sound it cannot make.
		hasSound = sound != null && sound.plan() != null;
		if (!hasSound) {
			end();
			if (sound != null) {
				host.onSound(false);
			}
			return;
		}
		if (page == null) {
			page = host.openSound(this);
			gl = page == null ? null : page.gl();
			if (gl == null) {
				return;
			}
			device = new GlDevice();
			sources = new UniformSources(host);
			player = new SoundPlayer(host.soundRate());
			inItsContext(this::prepare);
		}
		if (gl != null) {
			inItsContext(() -> take(shader, copies));
		}
	}

	private void prepare() {
		device.disable(GLES20.GL_CULL_FACE);
		device.disable(GLES20.GL_BLEND);
		device.disable(GLES20.GL_DEPTH_TEST);
		device.setClearColor(0f, 0f, 0f, 1f);
		device.createContextResources(3);
		formats = device.tried(device.targetFormats(3), List.of(HostDirective.Format.RGBA16F));
	}

	/** The passes it reads have other sizes now, or it is new. Too large, it goes on with those of before. */
	private void take(PlanShader shader, PassCopies copies) {
		if (copies != null && Preparation.hasErrors(copies.problems())) {
			copies.leave(device);
		} else if (current == null) {
			build(shader, copies);
		} else {
			var before = current.copies();
			current.setCopies(copies);
			if (before != null) {
				before.leave(device);
			}
			want();
		}
	}

	private void build(PlanShader shader, PassCopies copies) {
		var plan = shader.preparation().plan();
		var errors = new ArrayList<ProjectDiagnostic>();
		var next = !formats.drawn().contains(HostDirective.Format.RGBA16F) ? null : PlanRuntime.link(device,
				new PlanShader(new Preparation(plan.sound().plan(), List.of(), List.of(), shader.preparation().files()),
						1f, shader.textureFix(), shader.tunings(), null), null, formats, () -> false, errors);
		if (next != null && (hearsItself(next) || !PlanSupport.refusalsOfSound(plan, formats).isEmpty())) {
			next.release();
			next = null;
		}
		if (next == null) {
			if (copies != null) {
				copies.leave(device);
			}
			return;
		}
		current = next;
		current.setCopies(copies);
		if (copies != null) {
			copies.setOnWanted(told);
		}
		current.forgetSources();
		runs = null;
		current.loadTextures(() -> inItsContext(this::upload));
		upload();
	}

	/** Does nothing until its pictures are decoded. */
	private void upload() {
		var errors = new ArrayList<ProjectDiagnostic>();
		current.upload(errors);
		if (!current.isComplete() && !current.hasFailed()) {
			return;
		}
		runs = !current.hasFailed() && current.createTargets(BLOCK, 1, errors) == ShaderSwap.Allocation.MADE;
		if (runs) {
			current.begin();
			page.ready(isAhead(current), current.readsItself());
			want();
		} else {
			current.release();
			current = null;
		}
		host.onSound(runs);
	}

	/** The loudspeaker would feed the microphone, and a camera belongs to the picture's context (SoundMaker). */
	private static boolean hearsItself(PlanRuntime build) {
		return build.passes().stream().flatMap(pass -> pass.uniforms.keySet().stream())
				.anyMatch(name -> name.equals("micAmplitude") || name.startsWith("camera")
						&& UniformTable.BUILTINS.stream().anyMatch(builtin -> builtin.getName().equals(name)));
	}

	private static boolean isAhead(PlanRuntime build) {
		var pass = build.passes().get(0);
		return pass.table == UniformTable.BUILTINS && pass.bindings.drawn.isEmpty() && UniformTable.BUILTINS.stream()
				.map(UniformDef::getName).allMatch(name -> !pass.uniforms.containsKey(name) || AHEAD.contains(name));
	}

	/** Draw the block that begins at this sample. */
	void draw(long first) {
		inItsContext(() -> {
			if (first == 0) {
				current.restart();
			}
			if (builtins == null) {
				builtins = new ActiveBuiltins(device, current, sources);
			}
			inputs.copyTo(frame);
			int rate = host.soundRate();
			frame.soundPosition = (int) (first & Integer.MAX_VALUE);
			frame.frame = (int) (first / BLOCK);
			frame.time = frame.runtime = (float) (first / (double) rate);
			frame.timeDelta = BLOCK / (float) rate;
			frame.frameRate = rate / (float) BLOCK;
			sources.update(host.nanoTime());
			current.drawBlock(builtins, frame, false, nowhere);
		});
	}

	/** What goes to the ears, and to the picture, of a block that was drawn. */
	void guard(boolean isFirst, float[] block) {
		if (isFirst) {
			player.restart();
		}
		player.guard(block);
	}

	/** Unheard and unread it holds no sensor, and nothing is read back for it. */
	private void want() {
		if (current == null) {
			return;
		}
		boolean isWanted = isAudible || isRead;
		if (!isWanted) {
			sources.stop();
			builtins = null;
		}
		if (current.copies() != null) {
			current.copies().want(isWanted);
		}
		page.want(isAudible, isRead);
	}

	void setAudible(boolean isAudible) {
		this.isAudible = isAudible;
		want();
	}

	void setRead(boolean isRead) {
		this.isRead = isRead;
		want();
	}

	void end() {
		if (gl != null) {
			inItsContext(() -> {
				sources.stop();
				builtins = null;
				if (current != null) {
					current.release();
					current = null;
				}
			});
		}
		if (page != null) {
			page.close();
			page = null;
			gl = null;
		}
		runs = false;
	}

	void lost() {
		end();
	}

	/** The page records no film and has no song. */
	void setTap(SoundPlayer.Tap tap) {
	}

	/** Trying another hour or weather is the app's alone (Adjust). */
	void tryOut(Tried tried) {
	}

	void setRoom(boolean room) {
	}

	int tapRate() {
		return 0;
	}

	boolean isWithheld() {
		return false;
	}

	long place() {
		return Long.MAX_VALUE;
	}

	SongPlace song() {
		return null;
	}

	void playSongFrom(double micros) {
	}

	void restart() {
		sample = 0;
		if (isMade()) {
			page.restart();
		}
	}

	int position() {
		return (int) ((long) (isMade() ? page.position() : sample) & Integer.MAX_VALUE);
	}

	void goOnAt(int sample) {
		this.sample = sample;
	}

	int heard(Playback.Draw draw, float timeDelta) {
		double went = hasSound && draw == Playback.Draw.FRAME ? timeDelta * (double) host.soundRate() : 0;
		if (isMade()) {
			page.heard(went);
		} else {
			sample += went;
		}
		return position();
	}

	@Override
	public long newest(float[] left, float[] right) {
		if (isMade()) {
			return (long) page.newest(left, right);
		}
		Arrays.fill(left, 0f);
		Arrays.fill(right, 0f);
		return 0;
	}

	/** Null while its pictures are on their way. */
	Boolean runs() {
		return runs;
	}

	private boolean isMade() {
		return Boolean.TRUE.equals(runs);
	}

	/** Told where it becomes known (upload). */
	boolean takeKnown() {
		return false;
	}

	/** An error would stop the picture: the page says only that there is no sound (PageEngine.onSound). */
	List<ProjectDiagnostic> problems() {
		return List.of();
	}

	boolean takeFresh() {
		return false;
	}

	void setPaused(boolean isPaused) {
	}

	void setHidden(boolean isHidden) {
	}

	void rest(boolean stands, boolean isPaused) {
	}

	void applyTuning() {
	}

	boolean hearsTouch() {
		return false;
	}
}
