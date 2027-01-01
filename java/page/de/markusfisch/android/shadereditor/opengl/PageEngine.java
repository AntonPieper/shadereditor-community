package de.markusfisch.android.shadereditor.opengl;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.opengl.GLES20;

import androidx.lifecycle.LifecycleOwner;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.teavm.jso.JSExport;
import org.teavm.jso.core.JSDate;
import org.teavm.jso.typedarrays.Float32Array;
import org.teavm.jso.typedarrays.Float64Array;

import de.markusfisch.android.shadereditor.hardware.MicInputListener;
import de.markusfisch.android.shadereditor.hardware.SensorRegistry;
import de.markusfisch.android.shadereditor.project.ProjectDiagnostic;
import site.Gl;
import site.Page;
import site.Phone;
import site.Sound;

/**
 * The app's ShaderEngine on a page: what ShaderView is on Android. It is in the app's package because Pace tells
 * what is due only there.
 */
public final class PageEngine implements EngineHost, ShaderEngine.Pacer, ShaderEngine.Listener {
	private static final long MILLISECOND = 1000000;

	private final Gl gl;
	private final Page page;
	private final Phone phone;
	private final WallClock wall = new WallClock() {
		@Override
		public long millis() {
			return (long) page.wallClock();
		}

		/** TeaVM's time zone is UTC: only the browser knows how far the place is from it. */
		@Override
		public int utcOffset(long millis) {
			return -new JSDate(millis).getTimezoneOffset() * 60;
		}

		@Override
		public Date date(long millis) {
			var date = new JSDate(millis);
			return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(),
					date.getSeconds());
		}
	};
	private final LifecycleOwner owner = new LifecycleOwner() {
	};
	private final ShaderEngine engine;
	/** Of the running shader, by the bytes the plan has in place of their files. */
	private final Map<byte[], Bitmap> pictures = new HashMap<>();
	/** What the running file asks for at most, 0 for any. */
	private int fps;
	private boolean rests;
	private EngineSound sound;
	/** When the next frame of `fps` is due. */
	private long due;
	/** When something that a resting picture reads changes. */
	private long wanted;
	private boolean isAsked;
	/** The screen's last frame. */
	private long last;

	private PageEngine(Gl gl, Page page) {
		this.gl = gl;
		this.page = page;
		phone = new Phone(page);
		use();
		engine = new ShaderEngine(this, new GlDevice(), Builder.BETWEEN_FRAMES);
		engine.setPacer(this);
		// The page changes the size by itself, to spare a slow device.
		engine.setGoesOnOverResize(true);
		engine.setListener(this);
		engine.setRenderRequester(() -> {
			isAsked = true;
			page.ask();
		});
	}

	/** Android has one context to a thread; here the engines take turns. */
	private void use() {
		GLES20.use(gl);
	}

	public static void main(String[] args) {
	}

	/** An engine for a fresh context. */
	@JSExport
	public static PageEngine open(Gl gl, Page page) {
		return new PageEngine(gl, page);
	}

	/** Run the shader of a file of runs/ on a surface of this size, in pixels. */
	@JSExport
	public void show(PlanFile.Node plan, int width, int height) {
		use();
		var preparation = PlanFile.read(plan, pictures);
		BitmapFactory.add(pictures);
		engine.setPlan(preparation, 1f, plan, null);
		engine.onContextCreated(3);
		engine.onSurfaceChanged(width, height);
		isAsked = true;
	}

	@JSExport
	public void resize(int width, int height) {
		use();
		engine.onSurfaceChanged(width, height);
		isAsked = true;
	}

	/** The screen was turned, which after half a turn has the size it had. */
	@JSExport
	public void turned() {
		phone.turned();
	}

	/** The screen has a frame. Draws the shader's if one is due, and says whether it did. */
	@JSExport
	public boolean frame() {
		long now = nanoTime();
		long took = now - last;
		last = now;
		boolean isInTime = fps == 0 || Pace.isDue(due, now, took);
		if (!isAsked && !(isInTime && (!rests || now >= wanted))) {
			return false;
		}
		if (fps > 0 && isInTime) {
			due = Pace.next(due, now, fps);
		}
		isAsked = false;
		wanted = Long.MAX_VALUE;
		use();
		engine.drawFrame();
		return true;
	}

	/** The page is shown again: nobody is told what fingers and sensors did before, nor how long it was hidden. */
	@JSExport
	public void shown() {
		engine.skipLists();
		isAsked = true;
	}

	/** Back to the beginning. */
	@JSExport
	public void restart() {
		engine.restart();
		isAsked = true;
	}

	/** Let go of everything but the context. */
	@JSExport
	public void close() {
		use();
		engine.onDetached();
		BitmapFactory.remove(pictures);
	}

	/** How many numbers a place has: the finger, what it does, when in milliseconds, and a value for each axis. */
	private static final int PLACE = 3 + Touch.AXES.size();

	/**
	 * Fingers in pixels from the top left, three numbers for each: x, y and how wide it is. `action` is of Touch.
	 * `places` is what each finger did since the call before, the oldest first.
	 */
	@JSExport
	public void touch(int action, Float32Array pointers, Float64Array places) {
		List<Touch.Place> did = new ArrayList<>();
		for (int at = 0; at < places.getLength(); at += PLACE) {
			float[] values = new float[Touch.AXES.size()];
			for (int i = 0; i < values.length; ++i) {
				values[i] = (float) places.get(at + 3 + i);
			}
			did.add(new Touch.Place((int) places.get(at), (int) places.get(at + 1), (long) (places.get(at + 2) * 1e6),
					values));
		}
		engine.pointer(new Touch(action, pointers.copyToJavaArray(), pointers.getLength() / 3, null, did));
	}

	/** A reading of a sensor, in Android's units and axes, by Android's number for it. */
	@JSExport
	public void sensed(int type, Float32Array values, double time) {
		phone.sensed(type, values.copyToJavaArray(), time);
	}

	/** The accelerometer, where the browser has nothing better; isGravity when it does not know that either. */
	@JSExport
	public void felt(Float32Array values, double time, boolean isGravity) {
		phone.felt(values.copyToJavaArray(), time, isGravity);
	}

	@JSExport
	public void night(boolean isNight) {
		phone.night(isNight);
	}

	@JSExport
	public void battery(int level, boolean isCharging) {
		phone.battery(level, isCharging);
	}

	/** How many samples of the microphone a shader reads. */
	@JSExport
	public int microphoneSamples() {
		return MicInputListener.SAMPLES;
	}

	/** The newest samples of the microphone, -1 to 1, the newest last. */
	@JSExport
	public void heard(Float32Array samples) {
		phone.heard(samples.copyToJavaArray());
	}

	/** Whether the shader's own sound is heard, if it has one. */
	@JSExport
	public void setAudible(boolean isAudible) {
		use();
		engine.setAudible(isAudible);
	}

	/** Draw the block of the sound that begins at this sample, into the context of site.Sound. */
	@JSExport
	public void drawSound(double first) {
		sound.draw((long) first);
	}

	/** A block as it was drawn, pairs of left and right, in the order of the blocks: as it is heard. */
	@JSExport
	public Float32Array guardSound(boolean isFirst, Float32Array pairs) {
		float[] block = pairs.copyToJavaArray();
		sound.guard(isFirst, block);
		return Float32Array.copyFromJavaArray(block);
	}

	/** What plays the sound of this engine, or null. */
	Sound openSound(EngineSound sound) {
		this.sound = sound;
		return page.openSound();
	}

	/** Whether the shader has a sound that can be made here. */
	@Override
	public void onSound(boolean has) {
		page.sounds(has);
	}

	@Override
	public void onPace(int fps, boolean rests) {
		if (fps != this.fps) {
			engine.paceChanged(fps);
			due = nanoTime();
		}
		this.fps = fps;
		this.rests = rests;
	}

	@Override
	public void onFrameDue(long at) {
		wanted = at;
	}

	@Override
	public void onDiagnostics(List<ProjectDiagnostic> diagnostics) {
		for (var diagnostic : ProjectDiagnostic.distinct(diagnostics)) {
			if (diagnostic.severity() == ProjectDiagnostic.Severity.ERROR) {
				page.refuse(diagnostic.file() == null ? null : diagnostic.file().toString(),
						diagnostic.line(), diagnostic.message());
			}
		}
	}

	/** Told in the frame in which a shader begins to draw. */
	@Override
	public void onPasses(RunningPasses passes) {
		if (!passes.rows().isEmpty()) {
			page.begin();
		}
	}

	@Override
	public void onFramesPerSecond(int fps) {
	}

	@Override
	public void onSettled(int request, boolean drew) {
	}

	@Override
	public Context context() {
		return phone;
	}

	@Override
	public boolean onPermissionNeeded(String permission, Runnable granted, Runnable denied) {
		return false;
	}

	@Override
	public boolean onNotificationAccessNeeded() {
		return false;
	}

	/** A browser tells the level, which site.Phone hands on, and no current. */
	@Override
	public boolean hasBattery() {
		return false;
	}

	@Override
	public boolean hasNotifications() {
		return false;
	}

	@Override
	public LifecycleOwner cameraOwner() {
		return owner;
	}

	@Override
	public int screenTurn() {
		return page.screenTurn();
	}

	@Override
	public int soundRate() {
		return page.soundRate();
	}

	@Override
	public SensorRegistry sensors() {
		return phone;
	}

	@Override
	public long nanoTime() {
		return (long) (page.now() * MILLISECOND);
	}

	@Override
	public WallClock wallClock() {
		return wall;
	}

	/** A browser gives a page no hold of what else the machine plays: the microphone stands in (PlaybackCapture). */
	@Override
	public boolean hasPlayback() {
		return true;
	}
}
