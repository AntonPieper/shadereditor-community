package de.markusfisch.android.shadereditor.opengl;

import android.graphics.Bitmap;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;
import org.teavm.jso.core.JSArrayReader;
import org.teavm.jso.typedarrays.Int32Array;

import de.markusfisch.android.shadereditor.project.Control;
import de.markusfisch.android.shadereditor.project.HostDirective;
import de.markusfisch.android.shadereditor.project.HostDirective.Filter;
import de.markusfisch.android.shadereditor.project.HostDirective.Format;
import de.markusfisch.android.shadereditor.project.HostDirective.Frame;
import de.markusfisch.android.shadereditor.project.HostDirective.Mipmap;
import de.markusfisch.android.shadereditor.project.HostDirective.TextureKind;
import de.markusfisch.android.shadereditor.project.HostDirective.Wrap;
import de.markusfisch.android.shadereditor.project.PassOutputs;
import de.markusfisch.android.shadereditor.project.Preparation;
import de.markusfisch.android.shadereditor.project.ProjectFiles;
import de.markusfisch.android.shadereditor.project.ProjectPath;
import de.markusfisch.android.shadereditor.project.RenderPlan;
import de.markusfisch.android.shadereditor.project.Said;
import de.markusfisch.android.shadereditor.project.SourceLocation;
import de.markusfisch.android.shadereditor.project.SourceMap;

/**
 * Reads the app's RenderPlan back from a file of runs/, where the build wrote it as the app's loader made it
 * (SiteLoader): the fields of its records by their names. Each record is made with all its fields, so that a
 * field the app adds or takes away does not compile here, unless the app keeps the constructor of before.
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
			byte[] file = file(picture);
			if (integer(picture, "width") > 0) {
				pictures.put(file, new Bitmap(integer(picture, "width"), integer(picture, "height"),
						pixels(picture, "pixels").copyToJavaArray()));
			}
			return files.put(path(picture, "path"), new ProjectFiles.Content(file, ""));
		});
		return new Preparation(plan(plan), List.of(), List.of(), files);
	}

	/**
	 * What the plan has in place of a file's bytes. The app knows a picture by how its file begins. A text and an
	 * OpenEXR file it reads itself, so these have their own bytes.
	 */
	private static byte[] file(Node picture) {
		if (integer(picture, "width") >= 0) {
			return new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'};
		}
		int[] bytes = pixels(picture, "pixels").copyToJavaArray();
		byte[] file = new byte[bytes.length];
		for (int i = 0; i < bytes.length; ++i) {
			file[i] = (byte) bytes[i];
		}
		return file;
	}

	private static RenderPlan plan(Node plan) {
		Node sound = node(plan, "sound");
		return new RenderPlan(
				list(plan, "programs", PlanFile::program),
				list(plan, "passes", PlanFile::pass),
				integer(plan, "output"),
				list(plan, "reset", PlanFile::index),
				list(plan, "controls", PlanFile::control),
				word(plan, "orientation", HostDirective.Orientation::valueOf),
				sound == null ? null : sound(sound), world(node(plan, "world")));
	}

	/** A song has a file of sound and no plan. */
	private static RenderPlan.Sound sound(Node sound) {
		Node made = node(sound, "plan");
		return new RenderPlan.Sound(made == null ? null : plan(made), path(sound, "song"), path(sound, "file"),
				integer(sound, "line"));
	}

	private static RenderPlan.World world(Node world) {
		return world == null ? null : new RenderPlan.World(integer(world, "pass"), size(node(world, "size")),
				integer(world, "window"), integer(world, "output"), integer(world, "step"), list(world, "units", PlanFile::size));
	}

	private static RenderPlan.Size size(Node size) {
		return new RenderPlan.Size(integer(size, "width"), integer(size, "height"));
	}

	private static RenderPlan.Scale scale(Node scale) {
		return new RenderPlan.Scale(number(scale, "x"), number(scale, "y"));
	}

	private static RenderPlan.Program program(Node program) {
		return new RenderPlan.Program(path(program, "file"), list(program, "lines", PlanFile::line),
				sourceMap(program), integer(program, "head"), path(program, "lacks"),
				list(program, "outputs", PlanFile::output), vertex(node(program, "vertex")),
				list(program, "asks", PlanFile::ask));
	}

	private static HostDirective.Ask ask(Node ask) {
		return new HostDirective.Ask(path(ask, "file"), integer(ask, "line"), text(ask, "what"), integer(ask, "a"),
				integer(ask, "b"), text(ask, "uniform"), integer(ask, "rows"));
	}

	private static RenderPlan.Vertex vertex(Node vertex) {
		return vertex == null ? null : new RenderPlan.Vertex(path(vertex, "file"),
				list(vertex, "lines", PlanFile::line), sourceMap(vertex), integer(vertex, "head"),
				path(vertex, "lacks"));
	}

	private static SourceMap sourceMap(Node program) {
		List<SourceLocation> lines = new ArrayList<>();
		list(program, "sourceMap", stretch -> {
			ProjectPath file = path(stretch, "file");
			int line = integer(stretch, "line");
			for (int i = 0; i < integer(stretch, "count"); ++i) {
				lines.add(file == null ? SourceLocation.GENERATED : new SourceLocation(file, line + i, null));
			}
			return null;
		});
		return new SourceMap(lines);
	}

	private static PassOutputs.Output output(Node output) {
		return new PassOutputs.Output(text(output, "name"), integer(output, "location"), text(output, "type"),
				flag(output, "array"), flag(output, "conditional"), integer(output, "line"), said(node(output, "fault")),
				word(output, "format", Format::valueOf));
	}

	private static Said said(Node said) {
		return said == null ? null
				: Said.of(Said.Kind.valueOf(text(said, "kind")), list(said, "values", PlanFile::asText).toArray());
	}

	private static Control control(Node control) {
		return new Control(path(control, "file"), integer(control, "pragma"), integer(control, "line"),
				text(control, "constant"), text(control, "name"), Control.Kind.valueOf(text(control, "kind")),
				number(control, "min"), number(control, "max"), list(control, "choices", PlanFile::line),
				list(control, "author", PlanFile::real), span(node(control, "statement")),
				span(node(control, "value")));
	}

	private static Control.Span span(Node span) {
		return span == null ? null : new Control.Span(integer(span, "start"), integer(span, "end"));
	}

	private static RenderPlan.Pass pass(Node pass) {
		return new RenderPlan.Pass(integer(pass, "program"), list(pass, "inputs", PlanFile::input),
				target(node(pass, "target")), list(pass, "starts", PlanFile::start), flag(pass, "history"),
				flag(pass, "perFrame"), draw(node(pass, "draw")), loop(node(pass, "loop")), keep(node(pass, "keep")));
	}

	private static RenderPlan.Keep keep(Node keep) {
		return keep == null ? null
				: new RenderPlan.Keep(integer(keep, "locations"), integer(keep, "shared"), path(keep, "file"), integer(keep, "line"));
	}

	private static RenderPlan.Start start(Node start) {
		return new RenderPlan.Start(integer(start, "location"), source(node(start, "source")), path(start, "file"),
				integer(start, "line"));
	}

	private static RenderPlan.Loop loop(Node loop) {
		return loop == null ? null
				: new RenderPlan.Loop(path(loop, "file"), integer(loop, "line"), integer(loop, "turns"),
				integer(loop, "count"), integer(loop, "output"));
	}

	private static HostDirective.Draw draw(Node draw) {
		return draw == null ? null : new HostDirective.Draw(path(draw, "file"), integer(draw, "line"),
				HostDirective.Mode.valueOf(text(draw, "mode")), integer(draw, "vertices"), integer(draw, "copies"),
				HostDirective.Blend.valueOf(text(draw, "blend")));
	}

	private static RenderPlan.Input input(Node input) {
		Node sampling = node(input, "sampling");
		return new RenderPlan.Input(text(input, "uniform"), word(input, "texture", TextureKind::valueOf),
				source(node(input, "source")), Frame.valueOf(text(input, "frame")),
				new RenderPlan.Sampling(Filter.valueOf(text(sampling, "min")), Filter.valueOf(text(sampling, "mag")),
						Mipmap.valueOf(text(sampling, "mipmap")), Wrap.valueOf(text(sampling, "wrapS")),
						Wrap.valueOf(text(sampling, "wrapT"))),
				path(input, "file"), integer(input, "line"));
	}

	private static RenderPlan.Source source(Node source) {
		return source == null ? null : new RenderPlan.Source(RenderPlan.Source.Kind.valueOf(text(source, "kind")),
				path(source, "image"), integer(source, "pass"), integer(source, "output"), text(source, "word"),
				word(source, "format", Format::valueOf));
	}

	private static RenderPlan.Target target(Node target) {
		return target == null ? null : new RenderPlan.Target(scale(node(target, "scale")), integer(target, "width"), integer(target, "height"),
				word(target, "format", Format::valueOf), integer(target, "formatLine"),
				Filter.valueOf(text(target, "present")), integer(target, "fps"), integer(target, "steps"),
				integer(target, "levels"), word(target, "order", HostDirective.Order::valueOf), path(target, "file"),
				integer(target, "line"), target(node(target, "of")));
	}

	/** A word of the app's, null where the plan has none. */
	private static <T> T word(Node node, String name, Function<String, T> read) {
		String word = text(node, name);
		return word == null ? null : read.apply(word);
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

	/** Null too where a file of runs/ was made before the app had the field: the site keeps such files. */
	@JSBody(params = {"node", "name"}, script = "return node[name] ?? null;")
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

	/** An element of a list of numbers that are not whole. */
	@JSBody(params = "node", script = "return node;")
	private static native double real(Node node);

	/** An element of a list of texts and numbers, as text. */
	@JSBody(params = "node", script = "return String(node);")
	private static native String asText(Node node);

	/** An element of a list of texts. */
	@JSBody(params = "node", script = "return node;")
	private static native String line(Node node);
}
