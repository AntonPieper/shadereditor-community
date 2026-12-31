package de.markusfisch.android.shadereditor.hardware;

/** A page decodes no song: EngineSound makes no sound of one, so this is never asked. */
public final class SongDecoder {
	public static Song open(byte[] file) throws Song.Unplayable {
		throw new UnsupportedOperationException();
	}
}
