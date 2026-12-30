package site;

import org.teavm.jso.JSByRef;
import org.teavm.jso.JSObject;

/** What a shader's own sound is played through (gallery/sound.ts), which asks PageEngine for its blocks. */
public interface Sound extends JSObject {
	/** Its own context, or null where there is none. */
	Gl gl();

	/** It can be drawn. isAhead: it is the same whenever it is made; hasPast: it reads the block before. */
	void ready(boolean isAhead, boolean hasPast);

	/** Whether it is to be heard, and whether the picture reads it. */
	void want(boolean isAudible, boolean isRead);

	/** Back to sample 0. */
	void restart();

	/** Once for every frame of the picture, whose time went on by so many samples. */
	void heard(double samples);

	/** The sample heard now. */
	double position();

	/** The samples up to that one, the newest last; a number that is the same for the same. */
	double newest(@JSByRef float[] left, @JSByRef float[] right);

	void close();
}
