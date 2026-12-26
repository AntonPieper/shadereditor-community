package android.hardware;

import android.os.Handler;

public abstract class SensorManager {
	public static final int SENSOR_DELAY_NORMAL = 3;
	public static final int AXIS_X = 1;
	public static final int AXIS_Y = 2;
	public static final int AXIS_MINUS_X = 0x81;
	public static final int AXIS_MINUS_Y = 0x82;

	public abstract Sensor getDefaultSensor(int type);

	public java.util.List<Sensor> getSensorList(int type) {
		throw new UnsupportedOperationException();
	}

	public abstract boolean registerListener(SensorEventListener listener, Sensor sensor, int period, Handler handler);

	public abstract void unregisterListener(SensorEventListener listener);

	public static boolean getRotationMatrix(float[] rotation, float[] inclination, float[] gravity, float[] magnetic) {
		throw new UnsupportedOperationException();
	}

	public static void getRotationMatrixFromVector(float[] rotation, float[] vector) {
		throw new UnsupportedOperationException();
	}

	public static boolean remapCoordinateSystem(float[] from, int x, int y, float[] to) {
		throw new UnsupportedOperationException();
	}

	public static float[] getOrientation(float[] rotation, float[] angles) {
		throw new UnsupportedOperationException();
	}

	public static float getInclination(float[] inclination) {
		throw new UnsupportedOperationException();
	}
}
