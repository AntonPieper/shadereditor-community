package de.markusfisch.android.shadereditor.opengl;

import android.graphics.Bitmap;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;
import org.teavm.jso.core.JSArrayReader;
import org.teavm.jso.typedarrays.Int32Array;

import de.markusfisch.android.shadereditor.project.HostDirective.Filter;
import de.markusfisch.android.shadereditor.project.HostDirective.Format;
import de.markusfisch.android.shadereditor.project.HostDirective.Frame;
import de.markusfisch.android.shadereditor.project.HostDirective.Mipmap;
import de.markusfisch.android.shadereditor.project.HostDirective.TextureKind;
import de.markusfisch.android.shadereditor.project.HostDirective.Wrap;
import de.markusfisch.android.shadereditor.project.Preparation;
import de.markusfisch.android.shadereditor.project.ProjectFiles;
import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.RenderPlan;
import de.markusfisch.android.shadereditor.project.SourceLocation;
import de.markusfisch.android.shadereditor.project.SourceMap;

/**
 * Reads the app's RenderPlan back from a file of runs/, where the build wrote it as the app's loader made it
 * (SiteLoader): the fields of its records by their names. A field that the app adds or takes away does not compile here.
 */
final class PlanFile {
	/** An object of the file. */
	interface Node extends JSObject {
	}

	private interface Reader<T> {
		T read(Node node);
	}

	private PlanFile() {
	}

	/** `pictures` are those of the plan that could be decoded, by what the plan has in place of their bytes. */
	static Preparation read(Node plan, Map<byte[], Bitmap> pictures) {
		Map<ProjectPath, ProjectFiles.Content> files = new HashMap<>();
		list(plan, "pictures", picture -> {
			byte[] file = {};
			if (integer(picture, "width") > 0) {
				pictures.put(file, new Bitmap(integer(picture, "width"), integer(picture, "height"),
						pixels(picture, "pixels").copyToJavaArray()));
			}
			return files.put(path(picture, "path"), new ProjectFiles.Content(file, ""));
		});
		return new Preparation(
				new RenderPlan(
						list(plan, "programs", PlanFile::program),
						list(plan, "passes", PlanFile::pass),
						integer(plan, "output"),
						list(plan, "reset", PlanFile::index)),
				List.of(), List.of(), files);
	}

	private static RenderPlan.Program program(Node program) {
		List<SourceLocation> lines = new ArrayList<>();
		list(program, "sourceMap", stretch -> {
			ProjectPath file = path(stretch, "file");
			int line = integer(stretch, "line");
			for (int i = 0; i < integer(stretch, "count"); ++i) {
				lines.add(file == null ? SourceLocation.GENERATED : new SourceLocation(file, line + i, null));
			}
			return null;
		});
		return new RenderPlan.Program(path(program, "file"), list(program, "lines", PlanFile::line),
				new SourceMap(lines), integer(program, "head"), path(program, "lacks"));
	}

	private static RenderPlan.Pass pass(Node pass) {
		return new RenderPlan.Pass(integer(pass, "program"), list(pass, "inputs", PlanFile::input),
				target(node(pass, "target")), source(node(pass, "initial")), flag(pass, "history"),
				flag(pass, "perFrame"));
	}

	private static RenderPlan.Input input(Node input) {
		Node sampling = node(input, "sampling");
		return new RenderPlan.Input(text(input, "uniform"), TextureKind.valueOf(text(input, "texture")),
				source(node(input, "source")), Frame.valueOf(text(input, "frame")),
				new RenderPlan.Sampling(Filter.valueOf(text(sampling, "min")), Filter.valueOf(text(sampling, "mag")),
						Mipmap.valueOf(text(sampling, "mipmap")), Wrap.valueOf(text(sampling, "wrapS")),
						Wrap.valueOf(text(sampling, "wrapT"))),
				path(input, "file"), integer(input, "line"));
	}

	private static RenderPlan.Source source(Node source) {
		return source == null ? null : new RenderPlan.Source(RenderPlan.Source.Kind.valueOf(text(source, "kind")),
				path(source, "image"), integer(source, "pass"));
	}

	private static RenderPlan.Target target(Node target) {
		return new RenderPlan.Target(number(target, "scale"), integer(target, "width"), integer(target, "height"),
				Format.valueOf(text(target, "format")), Filter.valueOf(text(target, "present")),
				integer(target, "fps"), integer(target, "steps"), path(target, "file"), integer(target, "line"));
	}

	private static ProjectPath path(Node node, String name) {
		String path = text(node, name);
		return path == null ? null : ProjectPath.of(path);
	}

	private static <T> List<T> list(Node node, String name, Reader<T> reader) {
		JSArrayReader<Node> nodes = array(node, name);
		List<T> list = new ArrayList<>();
		for (int i = 0; i < nodes.getLength(); ++i) {
			list.add(reader.read(nodes.get(i)));
		}
		return list;
	}

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native JSArrayReader<Node> array(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native Node node(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native String text(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native int integer(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native double number(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native boolean flag(Node node, String name);

	@JSBody(params = {"node", "name"}, script = "return node[name];")
	private static native Int32Array pixels(Node node, String name);

	/** An element of a list of numbers. */
	@JSBody(params = "node", script = "return node;")
	private static native int index(Node node);

	/** An element of a list of texts. */
	@JSBody(params = "node", script = "return node;")
	private static native String line(Node node);
}
