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

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

import de.markusfisch.android.shadereditor.hardware.AbstractListener;
import de.markusfisch.android.shadereditor.hardware.AccelerometerListener;
import de.markusfisch.android.shadereditor.hardware.SensorRegistry;

/** The phone that the app's engine believes to run on, made of what a page has. */
public final class Phone extends Context implements SensorRegistry {
	public final Page page;
	private final Map<Integer, SensorEventListener> sensors = new HashMap<>();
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

	public Phone(Page page) {
		this.page = page;
	}

	/** A reading, as Android's sensor of this type gives it. */
	public void sensed(int type, float[] values, double time) {
		SensorEventListener listener = sensors.get(type);
		if (listener != null) {
			SensorEvent event = new SensorEvent();
			event.values = values;
			event.timestamp = (long) (time * 1e6);
			listener.onSensorChanged(event);
		}
	}

	/**
	 * A reading of the accelerometer alone: the app's own listener parts it into gravity and the rest, as on a phone
	 * that has no sensors for these.
	 */
	public void felt(float[] values, double time, boolean isGravity) {
		if (accelerometer == null) {
			accelerometer = new AccelerometerListener(this);
		}
		SensorEvent event = new SensorEvent();
		event.values = values;
		event.timestamp = (long) (time * 1e6);
		accelerometer.onSensorChanged(event);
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

	@Override
	public boolean register(SensorEventListener listener, int type) {
		sensors.put(type, listener);
		page.watchSensor(type);
		return true;
	}

	/** As the app asks from its sensors' own thread on; a page has the rate its browser gives. */
	public boolean register(SensorEventListener listener, int type, int period) {
		return register(listener, type);
	}

	@Override
	public void unregister(SensorEventListener listener) {
		for (var type : sensors.keySet().toArray(new Integer[0])) {
			if (sensors.get(type) == listener) {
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
