package android.hardware.display;

import android.os.Handler;
import android.view.Display;

public abstract class DisplayManager {
	public interface DisplayListener {
		void onDisplayAdded(int displayId);

		void onDisplayRemoved(int displayId);

		void onDisplayChanged(int displayId);
	}

	public abstract Display getDisplay(int displayId);

	public abstract void registerDisplayListener(DisplayListener listener, Handler handler);

	public abstract void unregisterDisplayListener(DisplayListener listener);
}
