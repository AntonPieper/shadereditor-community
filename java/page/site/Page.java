package site;

import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Float32Array;

/** What the app's engine asks of the page it draws in (gallery/engine.ts, gallery/senses.ts). Times are in milliseconds. */
public interface Page extends JSObject {
	/** The clock that frames are timed by. */
	double now();

	/** The clock on the wall: UTC, since 1970. */
	double wallClock();

	/** How the screen is turned: 0 to 3 quarters. */
	int screenTurn();

	/** The shader begins or ends to read a sensor, by Android's number for it. Returns what it says of a phone at rest. */
	Float32Array watchSensor(int type);

	void leaveSensor(int type);

	/** The same of what the system knows: `night`, `battery` or `microphone`. `playback`: the microphone stands in for what is played. */
	void watch(String what);

	void leave(String what);

	/** How many samples a second the microphone has. */
	int soundRate();

	/** For a shader with a sound of its own; null where none is played, as in the build. */
	Sound openSound();

	/** Whether that can be made here. */
	void sounds(boolean has);

	/** A size change closes the camera and opens it again at once. */
	void openCamera(boolean front);

	void closeCamera();

	/** Put the camera's newest picture into a texture, its first row first. */
	void drawCamera(int texture);

	/** The size of that picture, 0 while there is none. */
	int cameraWidth();

	int cameraHeight();

	/** The engine has something to draw, such as a picture that is decoded now. */
	void ask();

	/** The shader draws, from this frame on. */
	void begin();

	/** The shader does not run, for one reason more. The line is from 1, or 0; the file may be null. */
	void refuse(String file, int line, String message);
}
