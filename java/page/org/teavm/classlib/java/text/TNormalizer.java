package org.teavm.classlib.java.text;

import org.teavm.jso.JSBody;

/** TeaVM's place for java.text.Normalizer, which the app asks of a path: the browser's own normalize. */
public final class TNormalizer {
	public enum Form {
		NFD, NFC, NFKD, NFKC
	}

	private TNormalizer() {
	}

	public static String normalize(CharSequence text, Form form) {
		return normalized(text.toString(), form.name());
	}

	@JSBody(params = {"text", "form"}, script = "return text.normalize(form);")
	private static native String normalized(String text, String form);
}
