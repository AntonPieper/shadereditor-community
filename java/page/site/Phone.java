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

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import de.markusfisch.android.shadereditor.hardware.AbstractListener;
import de.markusfisch.android.shadereditor.hardware.AccelerometerListener;
import de.markusfisch.android.shadereditor.hardware.GyroscopeListener;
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
	private AbstractListener microphone;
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

	public void heard(float amplitude) {
		if (microphone != null) {
			microphone.publish(new float[]{amplitude});
		}
	}

	public void listen(AbstractListener microphone) {
		this.microphone = microphone;
		page.watch("microphone");
	}

	public void stopListening() {
		microphone = null;
		page.leave("microphone");
	}

	/** A page has the rate its browser gives, whatever period is asked for. */
	@Override
	public boolean register(SensorEventListener listener, int type, int period) {
		sensors.computeIfAbsent(type, key -> new ArrayList<>()).add(listener);
		float[] atRest = page.watchSensor(type).copyToJavaArray();
		// The gyroscope counts from its first reading on, which is to be one of the phone in the hand.
		if (!(listener instanceof GyroscopeListener)) {
			tell(listener, atRest, page.now());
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
