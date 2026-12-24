package site;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.ProjectStore;

/**
 * The two ends of this process (build/loader.ts has the others). The build names a shader; before the
 * answer, it is asked for every file the app's loader wants to read. So nothing here opens a file, and
 * what may be read is decided in one place, the build's sandbox.
 *
 * Every text and every file is its length in four bytes, then its bytes.
 */
public final class Pipe implements ProjectStore {
	private static final int ASK = 0;
	private static final int ANSWER = 1;
	private static final int LIST = 2;

	private static final int ABSENT = 0;
	private static final int CONTENT = 1;

	private final DataInputStream in;
	private final DataOutputStream out;

	public Pipe(InputStream in, OutputStream out) {
		this.in = new DataInputStream(new BufferedInputStream(in));
		this.out = new DataOutputStream(new BufferedOutputStream(out));
	}

	/** The path of the next shader, or null when there is none. */
	public String next() throws IOException {
		try {
			return text();
		} catch (EOFException end) {
			return null;
		}
	}

	public void answer(String json) throws IOException {
		send(ANSWER, json);
	}

	@Override
	public Read read(ProjectPath path) {
		try {
			send(ASK, path.toString());
			int kind = in.readByte();
			if (kind == ABSENT) {
				return null;
			}
			return kind == CONTENT ? new Content(bytes(), "read") : new Failed(text());
		} catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}

	/** Null is the top. The answer has each name with a zero after it, and a slash before that if it is a folder's. */
	@Override
	public Listing list(ProjectPath folder) {
		try {
			send(LIST, folder == null ? "" : folder.toString());
			int kind = in.readByte();
			if (kind != CONTENT) {
				return kind == ABSENT ? null : new Unlisted(text());
			}
			List<Entry> entries = new ArrayList<>();
			String names = text();
			for (int at = 0, end; at < names.length(); at = end + 1) {
				end = names.indexOf('\0', at);
				boolean isFolder = names.charAt(end - 1) == '/';
				entries.add(new Entry(names.substring(at, isFolder ? end - 1 : end), isFolder));
			}
			return new Entries(entries);
		} catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}

	private void send(int kind, String text) throws IOException {
		byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
		out.writeByte(kind);
		out.writeInt(bytes.length);
		out.write(bytes);
		out.flush();
	}

	private String text() throws IOException {
		return new String(bytes(), StandardCharsets.UTF_8);
	}

	private byte[] bytes() throws IOException {
		byte[] bytes = new byte[in.readInt()];
		in.readFully(bytes);
		return bytes;
	}
}
