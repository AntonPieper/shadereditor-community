package org.teavm.classlib.java.text;

import java.util.Locale;

/**
 * TeaVM's place for java.text.BreakIterator, which its library does not have. The app's engine reaches it where it cuts
 * a long comment above a declaration for Look up, which a page does not show: a break is after white space, and else
 * between two characters.
 */
public final class TBreakIterator {
	private final boolean lines;
	private String text = "";

	private TBreakIterator(boolean lines) {
		this.lines = lines;
	}

	public static TBreakIterator getLineInstance(Locale locale) {
		return new TBreakIterator(true);
	}

	public static TBreakIterator getCharacterInstance(Locale locale) {
		return new TBreakIterator(false);
	}

	public void setText(String text) {
		this.text = text;
	}

	/** The last break before `offset`, 0 if there is none. */
	public int preceding(int offset) {
		for (int at = offset - 1; at > 0; at--) {
			if (lines ? Character.isWhitespace(text.charAt(at - 1)) : !Character.isLowSurrogate(text.charAt(at))) return at;
		}
		return 0;
	}
}
