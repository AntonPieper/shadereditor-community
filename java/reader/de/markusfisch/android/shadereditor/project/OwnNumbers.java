package de.markusfisch.android.shadereditor.project;

/**
 * In place of the app's, which are what somebody chose for the controls on their phone: Sharing writes them into what
 * it shares. Nobody chose anything for the build, so every file is as its author wrote it.
 */
public final class OwnNumbers {
	public interface Source {
		OwnNumbers of(ProjectFiles files, ProjectPath entry);
	}

	public static final OwnNumbers NONE = new OwnNumbers();

	private OwnNumbers() {
	}

	static OwnNumbers among(Source source, ProjectFiles files, java.util.Set<ProjectPath> shared,
			java.util.Collection<String> going, Builtins builtins, ShareList.Wanted wanted) {
		return NONE;
	}

	boolean touches(ProjectPath path) {
		return false;
	}

	byte[] into(ProjectPath path, byte[] bytes) {
		return bytes;
	}
}
