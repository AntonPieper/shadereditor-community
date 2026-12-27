package de.markusfisch.android.shadereditor.project;

import de.markusfisch.android.shadereditor.editor.Document;

/** The app's open project: of it, the loader meets only what its classes name of it, which is this. */
public final class OpenProject {
	public interface Wanted {
		boolean wanted();
	}

	/** The entry a folder's manifest names, as a path from the root; null where the manifest is not valid. */
	public record Manifest(ProjectPath entry) {
	}

	/** As the app reads it: the manifest in folder, "" for the root, or null where there is none. */
	static Manifest manifest(String folder, ProjectFiles files) {
		ProjectPath path = folder.isEmpty() ? ProjectManifest.FILE
				: ProjectPath.of(folder + "/" + ProjectManifest.FILE);
		if (!(files.read(path, Document.MAX_BYTES) instanceof ProjectFiles.Content content)) {
			return null;
		}
		String text = SourceText.decode(content.bytes());
		var manifest = text == null ? null : ProjectManifest.parse(text);
		return new Manifest(manifest == null || !manifest.isSuccess() ? null
				: folder.isEmpty() ? manifest.value().entry()
				: ProjectPath.of(folder + "/" + manifest.value().entry()));
	}
}
