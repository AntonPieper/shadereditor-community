package de.markusfisch.android.shadereditor.opengl;

/** In place of the app's, which compiles on a thread with a context of its own: a page has one thread. */
final class BuildThread implements Builder {
	@Override
	public void build(PlanLink link, int glesVersion, Runnable told) {
		IN_PLACE.build(link, glesVersion, told);
	}
}
