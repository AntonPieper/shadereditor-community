package de.markusfisch.android.shadereditor.opengl;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import de.markusfisch.android.shadereditor.project.Builtins;
import de.markusfisch.android.shadereditor.project.CompiledSource;
import de.markusfisch.android.shadereditor.project.FileKind;
import de.markusfisch.android.shadereditor.project.HostDirective.Frame;
import de.markusfisch.android.shadereditor.project.HostDirective.TextureKind;
import de.markusfisch.android.shadereditor.project.Preparation;
import de.markusfisch.android.shadereditor.project.PreprocessorScan;
import de.markusfisch.android.shadereditor.project.ProjectDiagnostic;
import de.markusfisch.android.shadereditor.project.ProjectLimits;
import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.RenderPlan;
import de.markusfisch.android.shadereditor.project.RenderPlan.Source;
import de.markusfisch.android.shadereditor.project.SourceAssembly;
import site.JsonText;
import site.Pipe;

/**
 * Reads shaders through the app's loader for the site's build, and tells it what the app says of them:
 * the errors, or what is drawn, in the words of format/run.ts. It is in the app's package because
 * PlanSource, which makes the text a driver gets, is known only there.
 */
public final class SiteLoader {
	/** A hostile file has an error in each of a million lines; nobody reads more than the first. */
	private static final int MOST_ERRORS = 20;

	/** The app links a program to learn whether it reads its last frame; a declaration has to do here. */
	private static final Pattern BACKBUFFER = Pattern.compile(
			"\\buniform\\s+(?:(?:lowp|mediump|highp)\\s+)?sampler2D\\s+" + UniformTable.BACKBUFFER + "\\b");

	private SiteLoader() {
	}

	public static void main(String[] args) throws IOException {
		Pipe pipe = new Pipe(System.in, System.out);
		Builtins builtins = UniformTable.builtins();
		for (String entry = pipe.next(); entry != null; entry = pipe.next()) {
			pipe.answer(JsonText.of(read(pipe, entry, builtins)));
		}
	}

	private static Map<String, Object> read(Pipe files, String entry, Builtins builtins) {
		var parsed = ProjectPath.parse(entry);
		if (!parsed.isSuccess()) {
			return errors(List.of(parsed.diagnostic()));
		}
		try {
			Preparation made = Preparation.prepare(files, parsed.value(), ProjectLimits.DEFAULT, builtins);
			return made.plan() == null ? errors(made.diagnostics()) : new Told(made).shader();
		} catch (UncheckedIOException brokenPipe) {
			throw brokenPipe;
		} catch (RuntimeException | StackOverflowError fault) {
			return errors(List.of(ProjectDiagnostic.error("the app's loader fails on it: " + fault)));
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

	/** One shader that the app runs. */
	private static final class Told {
		private final Preparation made;
		private final RenderPlan plan;
		/** Every pass, each before those it reads, and these before the one it starts as. */
		private final Set<RenderPlan.Pass> reached = new LinkedHashSet<>();
		/** The pictures that passes start as, in the order in which these were reached. */
		private final Set<ProjectPath> startPictures = new LinkedHashSet<>();

		Told(Preparation made) {
			this.made = made;
			plan = made.plan();
			reach(plan.passes().get(plan.output()));
		}

		Map<String, Object> shader() {
			List<Object> passes = new ArrayList<>();
			for (RenderPlan.Pass pass : reached) {
				passes.add(pass(pass));
			}
			List<String> order = new ArrayList<>();
			for (RenderPlan.Pass pass : plan.passes()) {
				if (pass.perFrame()) {
					order.add(id(pass));
				}
			}
			List<String> files = new ArrayList<>();
			for (SourceAssembly.Dependency file : made.uses()) {
				files.add(file.path().toString());
			}
			return object(
					"entry", id(plan.passes().get(plan.output())),
					"files", files,
					"passes", passes,
					"order", order,
					"pictures", pictures(),
					"pictureUses", pictureUses());
		}

		private void reach(RenderPlan.Pass pass) {
			if (!reached.add(pass)) {
				return;
			}
			for (RenderPlan.Input input : pass.inputs()) {
				if (input.source().kind() == Source.Kind.PASS) {
					reach(plan.passes().get(input.source().pass()));
				}
			}
			if (pass.initial() == null) {
				return;
			}
			if (pass.initial().kind() == Source.Kind.PASS) {
				reach(plan.passes().get(pass.initial().pass()));
			} else {
				startPictures.add(pass.initial().image());
			}
		}

		private String id(RenderPlan.Pass pass) {
			return plan.programs().get(pass.program()).file().toString();
		}

		/** What a source is in `ref` and `initial`. */
		private String ref(Source source) {
			return source.kind() == Source.Kind.PASS
					? id(plan.passes().get(source.pass()))
					: name(source.image());
		}

		private Map<String, Object> pass(RenderPlan.Pass pass) {
			RenderPlan.Program program = plan.programs().get(pass.program());
			// A browser with WebGL 2 is OpenGL ES 3, which compiles every version: this is never null.
			PlanSource source = PlanSource.of(program, 3, new ArrayList<>());
			BrowserText text = new BrowserText(source, made.files());
			List<Object> inputs = new ArrayList<>();
			for (RenderPlan.Input input : pass.inputs()) {
				inputs.add(input(input));
			}
			int version = CompiledSource.version(PreprocessorScan.scan(program.lines(), null));
			Map<String, Object> told = object(
					"id", id(pass),
					"source", text.source(),
					"es3", version >= 300,
					"history", pass.history() || BACKBUFFER.matcher(source.code()).find(),
					"frameLoop", pass.perFrame(),
					"ftimeMax", source.fTimeMax(),
					"target", target(pass.target()),
					"initial", pass.initial() == null ? null : ref(pass.initial()),
					"inputs", inputs);
			return object("pass", told, "code", source.code(), "places", text.places());
		}

		private Map<String, Object> input(RenderPlan.Input input) {
			Source source = input.source();
			// A plan has the backbuffer as the last frame of the pass itself; a shader cannot give a file this name.
			boolean isEngine = source.kind() == Source.Kind.ENGINE || input.uniform().equals(UniformTable.BACKBUFFER);
			Map<String, Object> told = object(
					"name", input.uniform(),
					"kind", isEngine ? "engine" : word(source.kind()));
			if (!isEngine) {
				told.put("ref", ref(source));
			}
			told.put("cube", input.texture() == TextureKind.CUBE);
			told.put("previous", !isEngine && input.frame() == Frame.PREVIOUS);
			told.put("min", word(input.sampling().min()));
			told.put("mag", word(input.sampling().mag()));
			told.put("mip", word(input.sampling().mipmap()));
			told.put("ws", word(input.sampling().wrapS()));
			told.put("wt", word(input.sampling().wrapT()));
			return told;
		}

		private static Map<String, Object> target(RenderPlan.Target target) {
			Map<String, Object> told = new LinkedHashMap<>();
			if (target.line() == 0) {
				return told;
			}
			told.put("seen", true);
			told.put("line", target.line());
			if (target.isFixed()) {
				told.put("size", List.of(target.width(), target.height()));
			} else if (target.scale() != 1) {
				told.put("scale", target.scale());
			}
			told.put("format", word(target.format()));
			told.put("present", word(target.present()));
			if (target.fps() > 0) {
				told.put("fps", target.fps());
			}
			return told;
		}

		/** The pictures that are inputs in the order they were read, then those that a pass only starts as. */
		private List<Object> pictures() {
			Set<ProjectPath> inputs = new LinkedHashSet<>();
			for (RenderPlan.Pass pass : reached) {
				for (RenderPlan.Input input : pass.inputs()) {
					inputs.add(input.source().image());
				}
			}
			Set<ProjectPath> pictures = new LinkedHashSet<>(made.files().keySet());
			pictures.retainAll(inputs);
			pictures.addAll(startPictures);
			List<Object> told = new ArrayList<>();
			for (ProjectPath picture : pictures) {
				String format = FileKind.picture(made.files().get(picture).bytes());
				told.add(object("ref", picture.toString(), "mime", "image/" + format.toLowerCase(Locale.ROOT)));
			}
			return told;
		}

		/** Where each picture is read, in the order in which the app looks for a place to report it. */
		private List<Object> pictureUses() {
			List<Object> uses = new ArrayList<>();
			for (RenderPlan.Pass pass : plan.passes()) {
				for (RenderPlan.Input input : pass.inputs()) {
					if (input.source().kind() == Source.Kind.IMAGE) {
						uses.add(use(input.source(), input.texture() == TextureKind.CUBE, input.file(), input.line()));
					}
				}
			}
			for (RenderPlan.Pass pass : plan.passes()) {
				if (pass.initial() != null && pass.initial().kind() == Source.Kind.IMAGE) {
					uses.add(use(pass.initial(), false, pass.target().file(), pass.target().line()));
				}
			}
			return uses;
		}

		private static Map<String, Object> use(Source source, boolean isCube, ProjectPath file, int line) {
			return object("ref", name(source.image()), "cube", isCube, "file", name(file), "line", line);
		}
	}

	private static String word(Enum<?> value) {
		return value.name().toLowerCase(Locale.ROOT);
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
