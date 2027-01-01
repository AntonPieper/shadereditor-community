package de.markusfisch.android.shadereditor.opengl;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Stream;

import de.markusfisch.android.shadereditor.project.Builtins;
import de.markusfisch.android.shadereditor.project.CompiledSource;
import de.markusfisch.android.shadereditor.project.FileKind;
import de.markusfisch.android.shadereditor.project.HostDirective.TextureKind;
import de.markusfisch.android.shadereditor.project.LibraryAdding;
import de.markusfisch.android.shadereditor.project.Preparation;
import de.markusfisch.android.shadereditor.project.ProjectDiagnostic;
import de.markusfisch.android.shadereditor.project.ProjectLimits;
import de.markusfisch.android.shadereditor.project.HostDirective;
import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.RenderPlan;
import de.markusfisch.android.shadereditor.project.RenderPlan.Source;
import de.markusfisch.android.shadereditor.project.ShaderFiles;
import de.markusfisch.android.shadereditor.project.Sharing;
import de.markusfisch.android.shadereditor.project.ZipLimit;
import site.JsonText;
import site.Pipe;

/**
 * Reads shaders through the app's loader for the site's build, and tells it what the app says of them:
 * the errors, or the plan of what is drawn (format/run.ts). A path that ends with a slash is the folder of a
 * library, of which it tells whether the app could add it. It is in the app's package because
 * PlanSource, which makes the text a driver gets, is known only there.
 */
public final class SiteLoader {
	/** A hostile file has an error in each of a million lines; nobody reads more than the first. */
	private static final int MOST_ERRORS = 20;

	private SiteLoader() {
	}

	public static void main(String[] args) throws IOException {
		Pipe pipe = new Pipe(System.in, System.out);
		Builtins builtins = UniformTable.builtins();
		for (String entry = pipe.next(); entry != null; entry = pipe.next()) {
			pipe.answer(JsonText.of(entry.endsWith("/")
					? library(pipe, entry.substring(0, entry.length() - 1)) : read(pipe, entry, builtins)));
		}
	}

	private static Map<String, Object> read(Pipe files, String entry, Builtins builtins) {
		var parsed = ProjectPath.parse(entry);
		if (!parsed.isSuccess()) {
			return errors(List.of(parsed.diagnostic()));
		}
		try {
			Preparation made = Preparation.prepare(files, parsed.value(), ProjectLimits.DEFAULT, builtins);
			if (made.plan() == null) {
				return errors(made.diagnostics());
			}
			// As the app shares it, so that it runs in the app too: with the libraries whole and their manifest.
			Sharing shared = ShaderFiles.of(files, parsed.value(), builtins);
			// One with a dot name was read; the site has a sentence for its name.
			var lost = shared.missing().stream().filter(path -> !made.files().containsKey(ProjectPath.of(path)))
					.map(path -> ProjectDiagnostic.error(path + " cannot go along with the shader")).toList();
			return lost.isEmpty() ? shader(made, shared) : errors(lost);
		} catch (UncheckedIOException brokenPipe) {
			throw brokenPipe;
		} catch (IOException unreadable) {
			return errors(List.of(ProjectDiagnostic.error(unreadable.getMessage())));
		} catch (RuntimeException | StackOverflowError fault) {
			return errors(List.of(ProjectDiagnostic.error("the app's loader fails on it: " + fault)));
		}
	}

	/** The app's own look at what a library brings to a shader, main.frag, that has none yet. */
	private static Map<String, Object> library(Pipe files, String name) {
		try {
			LibraryAdding.look(files, ProjectPath.of("main.frag"), manifest -> null, new LibraryAdding.Source(
					files, ProjectPath.of(name), name, "a/" + name + "@1", false, Set.of()));
			return object();
		} catch (UncheckedIOException brokenPipe) {
			throw brokenPipe;
		} catch (LibraryAdding.Refused refused) {
			return errors(List.of(ProjectDiagnostic.error(refused.getMessage())));
		} catch (RuntimeException | StackOverflowError fault) {
			return errors(List.of(ProjectDiagnostic.error("the app fails on it: " + fault)));
		}
	}

	private static Map<String, Object> errors(List<ProjectDiagnostic> diagnostics) {
		List<Object> errors = new ArrayList<>();
		int count = 0;
		for (ProjectDiagnostic diagnostic : ProjectDiagnostic.distinct(diagnostics)) {
			if (diagnostic.severity() == ProjectDiagnostic.Severity.ERROR && ++count <= MOST_ERRORS) {
				errors.add(object(
						"file", name(diagnostic.file()),
						"line", diagnostic.line(),
						"message", diagnostic.message()));
			}
		}
		return object("errors", errors, "count", count);
	}

	/** A shader that the app runs: its plan as PlanFile.java reads it, and what the site itself asks of it. */
	private static Map<String, Object> shader(Preparation made, Sharing shared) {
		RenderPlan plan = made.plan();
		Map<String, Object> manifests = new LinkedHashMap<>();
		List<String> files = new ArrayList<>(shared.missing());
		shared.files().forEach((path, bytes) -> {
			if (ShaderFiles.isManifest(path)) {
				manifests.put(path, new String(bytes, StandardCharsets.UTF_8));
			} else {
				files.add(path);
			}
		});
		// A ZIP of one file also takes the manifest that makes it its folder's main shader.
		shared.naming().forEach((path, bytes) -> manifests.put(path, new String(bytes, StandardCharsets.UTF_8)));
		List<String> code = new ArrayList<>();
		for (RenderPlan.Program program : plan.programs()) {
			// A browser with WebGL 2 is OpenGL ES 3, which compiles every version: this is never null.
			PlanSource source = PlanSource.of(program, CompiledSource.language(3, 0), new ArrayList<>());
			code.add(source.code());
			code.add(source.vertexCode());
		}
		return object(
				"files", files,
				"manifests", manifests,
				"mostFiles", ZipLimit.FILES,
				"code", String.join("\n", code),
				"words", words(plan),
				// What the app warns of and still runs, as a line that is gone: the author reads it.
				"warnings", ProjectDiagnostic.distinct(made.diagnostics()).stream()
						.filter(diagnostic -> diagnostic.severity() == ProjectDiagnostic.Severity.WARNING)
						.map(diagnostic -> object("file", name(diagnostic.file()), "line", diagnostic.line(),
								"message", diagnostic.message()))
						.toList(),
				"framePasses", plan.passes().stream().filter(RenderPlan.Pass::perFrame).count(),
				"plan", PlanJson.of(plan),
				"pictures", pictures(made, plan),
				"pictureUses", pictureUses(plan));
	}

	/** What inputs are named by a word, and what lines ask for as a list: the touches, a sensor. */
	private static List<String> words(RenderPlan plan) {
		return Stream.concat(
				plan.passes().stream().flatMap(pass -> pass.inputs().stream()).map(input -> input.source().word())
						.filter(Objects::nonNull),
				plan.programs().stream().flatMap(program -> program.asks().stream()).map(HostDirective.Ask::what))
				.distinct().toList();
	}

	/** The files that the engine reads: the pictures, and each other file that an input takes as text. */
	private static List<Object> pictures(Preparation made, RenderPlan plan) {
		Set<ProjectPath> read = new HashSet<>();
		addImages(plan, read);
		// A song has none.
		if (plan.sound() != null && plan.sound().plan() != null) {
			addImages(plan.sound().plan(), read);
		}
		List<Object> pictures = new ArrayList<>();
		made.files().forEach((path, file) -> {
			String format = FileKind.picture(file.bytes());
			if (format != null || read.contains(path)) {
				pictures.add(object("path", path.toString(),
						"mime", format == null ? "text/plain" : format.equals(FileKind.EXR) ? "image/x-exr"
								: "image/" + format.toLowerCase(Locale.ROOT)));
			}
		});
		return pictures;
	}

	private static void addImages(RenderPlan plan, Set<ProjectPath> images) {
		for (RenderPlan.Pass pass : plan.passes()) {
			for (RenderPlan.Input input : pass.inputs()) {
				if (input.source().kind() == Source.Kind.IMAGE) {
					images.add(input.source().image());
				}
			}
		}
	}

	/** Where each picture is read, in the order in which the app looks for a place to report it. */
	private static List<Object> pictureUses(RenderPlan plan) {
		List<Object> uses = new ArrayList<>();
		for (RenderPlan.Pass pass : plan.passes()) {
			for (RenderPlan.Input input : pass.inputs()) {
				if (input.source().kind() == Source.Kind.IMAGE) {
					uses.add(use(input.source(), input.texture() == TextureKind.CUBE, input.file(), input.line()));
				}
			}
		}
		for (RenderPlan.Pass pass : plan.passes()) {
			for (RenderPlan.Start start : pass.starts()) {
				if (start.source().kind() == Source.Kind.IMAGE) {
					uses.add(use(start.source(), false, start.file(), start.line()));
				}
			}
		}
		return uses;
	}

	private static Map<String, Object> use(Source source, boolean isCube, ProjectPath file, int line) {
		return object("path", name(source.image()), "cube", isCube, "file", name(file), "line", line);
	}

	private static String name(ProjectPath path) {
		return path == null ? null : path.toString();
	}

	/** Names and values in turn, in this order. */
	private static Map<String, Object> object(Object... fields) {
		Map<String, Object> object = new LinkedHashMap<>();
		for (int i = 0; i < fields.length; i += 2) {
			object.put((String) fields[i], fields[i + 1]);
		}
		return object;
	}
}
