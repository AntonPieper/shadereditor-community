package de.markusfisch.android.shadereditor.opengl;

/** In place of the app's, which is a second context for a thread: a page makes no sound (EngineSound). */
interface SoundContext {
	interface Factory {
		SoundContext create();
	}

	final class Egl implements SoundContext {
	}
}
