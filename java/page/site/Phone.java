package site;

import android.content.BroadcastReceiver;
import android.content.ComponentCallbacks;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.media.AudioManager;
import android.os.BatteryManager;

import org.teavm.jso.JSBody;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import de.markusfisch.android.shadereditor.hardware.AccelerometerListener;
import de.markusfisch.android.shadereditor.hardware.GyroscopeListener;
import de.markusfisch.android.shadereditor.hardware.MicInputListener;
import de.markusfisch.android.shadereditor.hardware.SensorRegistry;

/** The phone that the app's engine believes to run on, made of what a page has. */
public final class Phone extends Context implements SensorRegistry {
	public final Page page;
	private final Map<Integer, List<SensorEventListener>> sensors = new HashMap<>();
	private final Configuration configuration = new Configuration();
	private final Resources resources = new Resources() {
		@Override
		public Configuration getConfiguration() {
			return configuration;
		}
	};
	private final AudioManager audio = new AudioManager();
	private ComponentCallbacks callbacks;
	private BroadcastReceiver receiver;
	/** Those who read the one microphone. */
	private final List<MicInputListener> microphones = new ArrayList<>();
	private AccelerometerListener accelerometer;
	private final List<ScreenTurn> turns = new ArrayList<>();

	public Phone(Page page) {
		this.page = page;
	}

	/** A reading, as Android's sensor of this type gives it. */
	public void sensed(int type, float[] values, double time) {
		for (var listener : sensors.getOrDefault(type, List.of())) {
			tell(listener, values, time);
		}
	}

	/** The clock that the browser's events are stamped with. */
	@JSBody(script = "return performance.now();")
	private static native double stamp();

	private static void tell(SensorEventListener listener, float[] values, double time) {
		SensorEvent event = new SensorEvent();
		event.values = values;
		event.timestamp = (long) (time * 1e6);
		listener.onSensorChanged(event);
	}

	/**
	 * A reading of the accelerometer alone: the app's own listener parts it into gravity and the rest, as on a phone
	 * that has no sensors for these.
	 */
	public void felt(float[] values, double time, boolean isGravity) {
		if (accelerometer == null) {
			accelerometer = new AccelerometerListener(this);
		}
		tell(accelerometer, values, time);
		float[] parts = new float[6];
		accelerometer.sample.read(parts);
		if (isGravity) {
			sensed(Sensor.TYPE_GRAVITY, Arrays.copyOf(parts, 3), time);
		}
		sensed(Sensor.TYPE_LINEAR_ACCELERATION, Arrays.copyOfRange(parts, 3, 6), time);
	}

	public void night(boolean isNight) {
		configuration.uiMode = isNight ? Configuration.UI_MODE_NIGHT_YES : 0;
		if (callbacks != null) {
			callbacks.onConfigurationChanged(configuration);
		}
	}

	/** `level` is of 100. */
	public void battery(int level, boolean isCharging) {
		if (receiver != null) {
			receiver.onReceive(this, new Intent() {
				@Override
				public int getIntExtra(String name, int otherwise) {
					return switch (name) {
						case BatteryManager.EXTRA_LEVEL -> level;
						case BatteryManager.EXTRA_SCALE -> 100;
						case BatteryManager.EXTRA_STATUS -> isCharging
								? BatteryManager.BATTERY_STATUS_CHARGING : otherwise;
						default -> otherwise;
					};
				}
			});
		}
	}

	public void heard(float[] samples) {
		for (var microphone : microphones) {
			microphone.heard(samples);
		}
	}

	/** `isPlayback`: it is to read what the computer plays, and gets the microphone instead. */
	public void listen(MicInputListener microphone, boolean isPlayback) {
		microphones.add(microphone);
		page.watch("microphone");
		if (isPlayback) {
			page.watch("playback");
		}
	}

	public void stopListening(MicInputListener microphone) {
		microphones.remove(microphone);
		if (microphones.isEmpty()) {
			page.leave("microphone");
		}
	}

	/** The sensors a page has: the ones it feels, and those it holds at what a resting phone says. */
	@Override
	public Found find(String type) {
		return switch (type) {
			case "android.sensor.accelerometer" -> moving(Sensor.TYPE_ACCELEROMETER);
			case "android.sensor.gyroscope" -> moving(Sensor.TYPE_GYROSCOPE);
			case "android.sensor.gravity" -> moving(Sensor.TYPE_GRAVITY);
			case "android.sensor.linear_acceleration" -> moving(Sensor.TYPE_LINEAR_ACCELERATION);
			case "android.sensor.magnetic_field" -> moving(Sensor.TYPE_MAGNETIC_FIELD);
			case "android.sensor.rotation_vector" -> moving(Sensor.TYPE_ROTATION_VECTOR);
			case "android.sensor.game_rotation_vector" -> moving(Sensor.TYPE_GAME_ROTATION_VECTOR);
			case "android.sensor.light" -> waking(Sensor.TYPE_LIGHT);
			case "android.sensor.pressure" -> waking(Sensor.TYPE_PRESSURE);
			case "android.sensor.proximity" -> waking(Sensor.TYPE_PROXIMITY);
			default -> null;
		};
	}

	private static Found moving(int type) {
		return new Found(type, SensorRegistry.MOTION, false);
	}

	private static Found waking(int type) {
		return new Found(type, SensorRegistry.SLOW, true);
	}

	/** A page has the rate its browser gives, whatever period is asked for. */
	@Override
	public boolean register(SensorEventListener listener, int type, int period) {
		sensors.computeIfAbsent(type, key -> new ArrayList<>()).add(listener);
		float[] atRest = page.watchSensor(type).copyToJavaArray();
		// The gyroscope counts from its first reading on, which is to be one of the phone in the hand.
		if (!(listener instanceof GyroscopeListener)) {
			tell(listener, atRest, stamp());
		}
		return true;
	}

	@Override
	public Runnable watchScreenTurn(ScreenTurn onTurn) {
		turns.add(onTurn);
		onTurn.onTurn(page.screenTurn());
		return () -> turns.remove(onTurn);
	}

	/** The screen was turned. */
	public void turned() {
		for (var onTurn : turns) {
			onTurn.onTurn(page.screenTurn());
		}
	}

	@Override
	public void unregister(SensorEventListener listener) {
		for (var type : sensors.keySet().toArray(new Integer[0])) {
			var listeners = sensors.get(type);
			if (listeners.remove(listener) && listeners.isEmpty()) {
				sensors.remove(type);
				page.leaveSensor(type);
			}
		}
	}

	@Override
	public Resources getResources() {
		return resources;
	}

	@Override
	public Object getSystemService(String name) {
		return Context.AUDIO_SERVICE.equals(name) ? audio : null;
	}

	@Override
	public Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter) {
		this.receiver = receiver;
		page.watch("battery");
		return null;
	}

	@Override
	public void unregisterReceiver(BroadcastReceiver receiver) {
		this.receiver = null;
		page.leave("battery");
	}

	@Override
	public void registerComponentCallbacks(ComponentCallbacks callbacks) {
		this.callbacks = callbacks;
		page.watch("night");
	}

	@Override
	public void unregisterComponentCallbacks(ComponentCallbacks callbacks) {
		this.callbacks = null;
		page.leave("night");
	}
}
