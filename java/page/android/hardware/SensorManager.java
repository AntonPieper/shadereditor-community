package android.hardware;

import android.os.Handler;

/** Android's class, as far as it calculates: by the formulas that its documentation gives. Matrices are nine numbers by rows. */
public final class SensorManager {
	public static final int AXIS_X = 1;
	public static final int AXIS_Y = 2;
	public static final int AXIS_MINUS_X = 0x81;
	public static final int AXIS_MINUS_Y = 0x82;
	public static final int SENSOR_DELAY_NORMAL = 3;

	private static final float FREE_FALL = .01f * 9.81f * 9.81f;

	/** Either matrix may be null. */
	public static boolean getRotationMatrix(float[] rotation, float[] inclination, float[] gravity, float[] field) {
		float ax = gravity[0];
		float ay = gravity[1];
		float az = gravity[2];
		float ex = field[0];
		float ey = field[1];
		float ez = field[2];
		// East is the field across what is up, north is up across east.
		float hx = ey * az - ez * ay;
		float hy = ez * ax - ex * az;
		float hz = ex * ay - ey * ax;
		float squared = ax * ax + ay * ay + az * az;
		float east = (float) Math.sqrt(hx * hx + hy * hy + hz * hz);
		if (squared < FREE_FALL || east < .1f) {
			return false;
		}
		hx /= east;
		hy /= east;
		hz /= east;
		float up = (float) Math.sqrt(squared);
		ax /= up;
		ay /= up;
		az /= up;
		float mx = ay * hz - az * hy;
		float my = az * hx - ax * hz;
		float mz = ax * hy - ay * hx;
		if (rotation != null) {
			set(rotation, hx, hy, hz, mx, my, mz, ax, ay, az);
		}
		if (inclination != null) {
			float strength = (float) Math.sqrt(ex * ex + ey * ey + ez * ez);
			float cos = (ex * mx + ey * my + ez * mz) / strength;
			float sin = (ex * ax + ey * ay + ez * az) / strength;
			set(inclination, 1, 0, 0, 0, cos, sin, 0, -sin, cos);
		}
		return true;
	}

	public static void getRotationMatrixFromVector(float[] rotation, float[] vector) {
		float x = vector[0];
		float y = vector[1];
		float z = vector[2];
		float w = vector.length > 3 ? vector[3] : (float) Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
		set(rotation,
				1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
				2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
				2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y));
	}

	private static void set(float[] matrix, float... values) {
		System.arraycopy(values, 0, matrix, 0, 9);
	}

	/** The phone's x and y lie along the named axes of the new one; z is across them. */
	public static boolean remapCoordinateSystem(float[] from, int x, int y, float[] to) {
		int toX = (x & 3) - 1;
		int toY = (y & 3) - 1;
		int toZ = 3 - toX - toY;
		int signX = x >= 0x80 ? -1 : 1;
		int signY = y >= 0x80 ? -1 : 1;
		int signZ = ((toX + 1) % 3 == toY ? 1 : -1) * signX * signY;
		for (int row = 0; row < 9; row += 3) {
			to[row + toX] = signX * from[row];
			to[row + toY] = signY * from[row + 1];
			to[row + toZ] = signZ * from[row + 2];
		}
		return true;
	}

	public static float[] getOrientation(float[] rotation, float[] angles) {
		angles[0] = (float) Math.atan2(rotation[1], rotation[4]);
		angles[1] = (float) Math.asin(-rotation[7]);
		angles[2] = (float) Math.atan2(-rotation[6], rotation[8]);
		return angles;
	}

	public static float getInclination(float[] inclination) {
		return (float) Math.atan2(inclination[5], inclination[4]);
	}

	// The engine gets its sensors from the page (site.Phone).

	public native Sensor getDefaultSensor(int type);

	public native boolean registerListener(SensorEventListener listener, Sensor sensor, int period, Handler handler);

	public native void unregisterListener(SensorEventListener listener);

	/** Only the app's own registry asks, which is not the page's (site.Phone). */
	public java.util.List<Sensor> getSensorList(int type) {
		return java.util.List.of();
	}
}
