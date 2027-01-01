package android.os;

public final class BatteryManager {
	public static final String EXTRA_LEVEL = "level";
	public static final String EXTRA_SCALE = "scale";
	public static final String EXTRA_VOLTAGE = "voltage";
	public static final String EXTRA_TEMPERATURE = "temperature";
	public static final int BATTERY_PROPERTY_CURRENT_NOW = 2;

	/** Asked only where a host has a battery to read, which neither the build nor a page has. */
	public long getLongProperty(int id) {
		throw new UnsupportedOperationException();
	}
}
