package android.hardware;

public final class Sensor {
	public static final int TYPE_ALL = -1;
	public static final int REPORTING_MODE_CONTINUOUS = 0;
	public static final int REPORTING_MODE_ONE_SHOT = 2;
	public static final int TYPE_ACCELEROMETER = 1;
	public static final int TYPE_MAGNETIC_FIELD = 2;
	public static final int TYPE_GYROSCOPE = 4;
	public static final int TYPE_LIGHT = 5;
	public static final int TYPE_PRESSURE = 6;
	public static final int TYPE_PROXIMITY = 8;
	public static final int TYPE_GRAVITY = 9;
	public static final int TYPE_LINEAR_ACCELERATION = 10;
	public static final int TYPE_ROTATION_VECTOR = 11;
	public static final int TYPE_GAME_ROTATION_VECTOR = 15;
	public static final int TYPE_GEOMAGNETIC_ROTATION_VECTOR = 20;

	public static final String STRING_TYPE_ACCELEROMETER = "android.sensor.accelerometer";
	public static final String STRING_TYPE_MAGNETIC_FIELD = "android.sensor.magnetic_field";
	public static final String STRING_TYPE_GYROSCOPE = "android.sensor.gyroscope";
	public static final String STRING_TYPE_GYROSCOPE_UNCALIBRATED = "android.sensor.gyroscope_uncalibrated";
	public static final String STRING_TYPE_MAGNETIC_FIELD_UNCALIBRATED = "android.sensor.magnetic_field_uncalibrated";
	public static final String STRING_TYPE_LIGHT = "android.sensor.light";
	public static final String STRING_TYPE_PRESSURE = "android.sensor.pressure";
	public static final String STRING_TYPE_PROXIMITY = "android.sensor.proximity";

	public int getType() {
		throw new UnsupportedOperationException();
	}

	public String getStringType() {
		throw new UnsupportedOperationException();
	}

	public int getReportingMode() {
		throw new UnsupportedOperationException();
	}
}
