package site;

import java.util.List;
import java.util.Map;

/** Maps, lists, texts, numbers, booleans and null as JSON. */
public final class JsonText {
	private JsonText() {
	}

	public static String of(Object value) {
		StringBuilder json = new StringBuilder();
		write(json, value);
		return json.toString();
	}

	private static void write(StringBuilder json, Object value) {
		if (value instanceof Map<?, ?> map) {
			char before = '{';
			for (Map.Entry<?, ?> entry : map.entrySet()) {
				json.append(before);
				quote(json, entry.getKey().toString());
				json.append(':');
				write(json, entry.getValue());
				before = ',';
			}
			json.append(map.isEmpty() ? "{}" : "}");
		} else if (value instanceof List<?> list) {
			char before = '[';
			for (Object element : list) {
				json.append(before);
				write(json, element);
				before = ',';
			}
			json.append(list.isEmpty() ? "[]" : "]");
		} else if (value instanceof String text) {
			quote(json, text);
		} else {
			json.append(value);
		}
	}

	private static void quote(StringBuilder json, String text) {
		json.append('"');
		for (int i = 0; i < text.length(); ++i) {
			char c = text.charAt(i);
			if (c == '"' || c == '\\') {
				json.append('\\').append(c);
			} else if (c < 0x20) {
				json.append(String.format("\\u%04x", (int) c));
			} else {
				json.append(c);
			}
		}
		json.append('"');
	}
}
