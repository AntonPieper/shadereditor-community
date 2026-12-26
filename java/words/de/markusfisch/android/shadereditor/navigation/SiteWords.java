package de.markusfisch.android.shadereditor.navigation;

import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import site.JsonText;

/**
 * Asks the app for the words a search finds a shader by (Tags) and for their names in its languages
 * (TagWords), and writes them as JSON. It reads texts, each its length in four bytes and then its bytes:
 * first what is asked, "tags" or "names", then for "tags" the path and the text of each file of one shader,
 * and for "names" the words. It is in the app's package because TagWords.match is known only there.
 */
public final class SiteWords {
	/** The languages TagWords.language tells apart. */
	private static final int LANGUAGES = 6;

	private SiteWords() {
	}

	public static void main(String[] args) throws IOException {
		DataInputStream in = new DataInputStream(System.in);
		Object answer = "tags".equals(text(in)) ? tags(in) : names(in);
		new PrintStream(System.out, true, "UTF-8").print(JsonText.of(answer));
	}

	private static List<String> tags(DataInputStream in) throws IOException {
		Set<String> words = new LinkedHashSet<>();
		for (String path = text(in); path != null; path = text(in)) {
			String text = text(in);
			if (Tags.reads(path)) {
				words.addAll(Tags.of(text));
			}
		}
		return new ArrayList<>(words);
	}

	/** By the word, its name in each language; only where one differs from the word. */
	private static Map<String, List<String>> names(DataInputStream in) throws IOException {
		Map<String, List<String>> names = new LinkedHashMap<>();
		for (String word = text(in); word != null; word = text(in)) {
			List<String> all = new ArrayList<>();
			for (int language = 0; language < LANGUAGES; ++language) {
				all.add(TagWords.match(word, "", language));
			}
			String[] same = new String[LANGUAGES];
			Arrays.fill(same, word);
			if (!all.equals(Arrays.asList(same))) {
				names.put(word, all);
			}
		}
		return names;
	}

	private static String text(DataInputStream in) throws IOException {
		int length;
		try {
			length = in.readInt();
		} catch (EOFException end) {
			return null;
		}
		byte[] bytes = new byte[length];
		in.readFully(bytes);
		return new String(bytes, StandardCharsets.UTF_8);
	}
}
