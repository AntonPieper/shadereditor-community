package android.opengl;

import java.nio.Buffer;

import org.teavm.jso.typedarrays.Uint8Array;

import site.Gl;

/** Android's class, for a page: what the app's engine calls of it goes to one WebGL 2 context. The numbers are Android's. */
public class GLES20 {
	public static final int GL_VIEWPORT = 0x0BA2;
	public static final int GL_STATIC_DRAW = 0x88E4;
	public static final int GL_ELEMENT_ARRAY_BUFFER = 0x8893;
	public static final int GL_ARRAY_BUFFER = 0x8892;
	public static final int GL_ACTIVE_UNIFORMS = 0x8B86;
	public static final int GL_ALIASED_POINT_SIZE_RANGE = 0x846D;
	public static final int GL_BLEND = 0x0BE2;
	public static final int GL_BOOL = 0x8B56;
	public static final int GL_BOOL_VEC2 = 0x8B57;
	public static final int GL_BOOL_VEC3 = 0x8B58;
	public static final int GL_BOOL_VEC4 = 0x8B59;
	public static final int GL_BYTE = 0x1400;
	public static final int GL_CLAMP_TO_EDGE = 0x812F;
	public static final int GL_COLOR_ATTACHMENT0 = 0x8CE0;
	public static final int GL_COLOR_BUFFER_BIT = 0x4000;
	public static final int GL_COMPILE_STATUS = 0x8B81;
	public static final int GL_CULL_FACE = 0x0B44;
	public static final int GL_DEPTH_BUFFER_BIT = 0x0100;
	public static final int GL_DEPTH_COMPONENT = 0x1902;
	public static final int GL_DEPTH_COMPONENT16 = 0x81A5;
	public static final int GL_DEPTH_TEST = 0x0B71;
	public static final int GL_DITHER = 0x0BD0;
	public static final int GL_EXTENSIONS = 0x1F03;
	public static final int GL_FLOAT = 0x1406;
	public static final int GL_FLOAT_MAT2 = 0x8B5A;
	public static final int GL_FLOAT_MAT3 = 0x8B5B;
	public static final int GL_FLOAT_VEC2 = 0x8B50;
	public static final int GL_FLOAT_VEC3 = 0x8B51;
	public static final int GL_FLOAT_VEC4 = 0x8B52;
	public static final int GL_FRAGMENT_SHADER = 0x8B30;
	public static final int GL_FRAMEBUFFER = 0x8D40;
	public static final int GL_FRAMEBUFFER_BINDING = 0x8CA6;
	public static final int GL_FRAMEBUFFER_COMPLETE = 0x8CD5;
	public static final int GL_INT = 0x1404;
	public static final int GL_INT_VEC2 = 0x8B53;
	public static final int GL_SCISSOR_TEST = 0x0C11;
	public static final int GL_LINEAR = 0x2601;
	public static final int GL_LINEAR_MIPMAP_LINEAR = 0x2703;
	public static final int GL_LINEAR_MIPMAP_NEAREST = 0x2701;
	public static final int GL_LINES = 0x0001;
	public static final int GL_LINE_LOOP = 0x0002;
	public static final int GL_LINE_STRIP = 0x0003;
	public static final int GL_LINK_STATUS = 0x8B82;
	public static final int GL_MAX_COMBINED_TEXTURE_IMAGE_UNITS = 0x8B4D;
	public static final int GL_MAX_CUBE_MAP_TEXTURE_SIZE = 0x851C;
	public static final int GL_MAX_TEXTURE_IMAGE_UNITS = 0x8872;
	public static final int GL_MAX_TEXTURE_SIZE = 0x0D33;
	public static final int GL_MIRRORED_REPEAT = 0x8370;
	public static final int GL_NEAREST = 0x2600;
	public static final int GL_NEAREST_MIPMAP_LINEAR = 0x2702;
	public static final int GL_NEAREST_MIPMAP_NEAREST = 0x2700;
	public static final int GL_NEVER = 0x0200;
	public static final int GL_NO_ERROR = 0x0000;
	public static final int GL_ONE = 1;
	public static final int GL_ONE_MINUS_SRC_ALPHA = 0x0303;
	public static final int GL_POINTS = 0x0000;
	public static final int GL_REPEAT = 0x2901;
	public static final int GL_RGBA = 0x1908;
	public static final int GL_SAMPLER_2D = 0x8B5E;
	public static final int GL_SAMPLER_CUBE = 0x8B60;
	public static final int GL_SRC_ALPHA = 0x0302;
	public static final int GL_TEXTURE0 = 0x84C0;
	public static final int GL_TEXTURE_2D = 0x0DE1;
	public static final int GL_TEXTURE_CUBE_MAP = 0x8513;
	public static final int GL_TEXTURE_CUBE_MAP_POSITIVE_X = 0x8515;
	public static final int GL_TEXTURE_MAG_FILTER = 0x2800;
	public static final int GL_TEXTURE_MIN_FILTER = 0x2801;
	public static final int GL_TEXTURE_WRAP_S = 0x2802;
	public static final int GL_TEXTURE_WRAP_T = 0x2803;
	public static final int GL_TRIANGLES = 0x0004;
	public static final int GL_TRIANGLE_FAN = 0x0006;
	public static final int GL_TRIANGLE_STRIP = 0x0005;
	public static final int GL_TRUE = 0x0001;
	public static final int GL_UNSIGNED_BYTE = 0x1401;
	public static final int GL_UNPACK_ALIGNMENT = 0x0CF5;
	public static final int GL_UNSIGNED_INT = 0x1405;
	public static final int GL_UNSIGNED_SHORT = 0x1403;
	public static final int GL_VERTEX_SHADER = 0x8B31;

	static Gl gl;

	/** The context that everything goes to from now on. Returns the one before. */
	public static Gl use(Gl context) {
		Gl before = gl;
		gl = context;
		return before;
	}

	public static void glActiveTexture(int unit) {
		gl.activeTexture(unit);
	}

	public static void glBindTexture(int target, int texture) {
		gl.bindTexture(target, texture);
	}

	public static void glDisable(int what) {
		gl.disable(what);
	}

	public static void glEnable(int what) {
		gl.enable(what);
	}

	public static boolean glIsEnabled(int what) {
		return gl.isEnabled(what);
	}

	public static void glClearColor(float red, float green, float blue, float alpha) {
		gl.clearColor(red, green, blue, alpha);
	}

	public static void glClear(int mask) {
		gl.clear(mask);
	}

	public static void glFinish() {
		gl.finish();
	}

	public static void glScissor(int x, int y, int width, int height) {
		gl.scissor(x, y, width, height);
	}

	public static void glUniform2i(int location, int x, int y) {
		gl.uniform2i(location, x, y);
	}

	public static void glViewport(int x, int y, int width, int height) {
		gl.viewport(x, y, width, height);
	}

	public static void glTexParameteri(int target, int name, int value) {
		gl.texParameteri(target, name, value);
	}

	public static void glGenerateMipmap(int target) {
		gl.generateMipmap(target);
	}

	public static int glGetError() {
		return gl.getError();
	}

	public static void glBindFramebuffer(int target, int framebuffer) {
		gl.bindFramebuffer(target, framebuffer);
	}

	public static void glFramebufferTexture2D(int target, int attachment, int kind, int texture, int level) {
		gl.framebufferTexture2D(target, attachment, kind, texture, level);
	}

	public static int glCheckFramebufferStatus(int target) {
		return gl.checkFramebufferStatus(target);
	}

	public static void glEnableVertexAttribArray(int location) {
		gl.enableVertexAttribArray(location);
	}

	public static void glDisableVertexAttribArray(int location) {
		gl.disableVertexAttribArray(location);
	}

	public static void glBlendFunc(int source, int target) {
		gl.blendFuncSeparate(source, target, source, target);
	}

	public static void glBlendFuncSeparate(int source, int target, int sourceAlpha, int targetAlpha) {
		gl.blendFuncSeparate(source, target, sourceAlpha, targetAlpha);
	}

	public static void glDrawArrays(int mode, int first, int count) {
		gl.drawArrays(mode, first, count);
	}

	public static int glCreateShader(int type) {
		return gl.createShader(type);
	}

	public static void glShaderSource(int shader, String text) {
		gl.shaderSource(shader, text);
	}

	public static void glCompileShader(int shader) {
		gl.compileShader(shader);
	}

	public static String glGetShaderInfoLog(int shader) {
		return gl.getShaderInfoLog(shader);
	}

	public static void glDeleteShader(int shader) {
		gl.deleteShader(shader);
	}

	public static int glCreateProgram() {
		return gl.createProgram();
	}

	public static void glAttachShader(int program, int shader) {
		gl.attachShader(program, shader);
	}

	public static void glBindAttribLocation(int program, int location, String name) {
		gl.bindAttribLocation(program, location, name);
	}

	public static void glLinkProgram(int program) {
		gl.linkProgram(program);
	}

	public static String glGetProgramInfoLog(int program) {
		return gl.getProgramInfoLog(program);
	}

	public static void glDeleteProgram(int program) {
		gl.deleteProgram(program);
	}

	public static void glUseProgram(int program) {
		gl.useProgram(program);
	}

	public static int glGetUniformLocation(int program, String name) {
		return gl.getUniformLocation(program, name);
	}

	public static void glUniform1i(int location, int value) {
		gl.uniform1i(location, value);
	}

	public static void glUniform1f(int location, float value) {
		gl.uniform1f(location, value);
	}

	public static void glGetIntegerv(int name, int[] values, int at) {
		values[at] = gl.getInteger(name);
	}

	public static void glGetFloatv(int name, float[] values, int at) {
		gl.getFloats(name, values, at);
	}

	/** The app asks for GL_EXTENSIONS only. */
	public static String glGetString(int name) {
		return gl.getExtensions();
	}

	public static void glGenTextures(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createTexture();
		}
	}

	public static void glDeleteTextures(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteTexture(names[i]);
		}
	}

	public static void glGenFramebuffers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createFramebuffer();
		}
	}

	public static void glDeleteFramebuffers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteFramebuffer(names[i]);
		}
	}

	public static void glTexImage2D(int target, int level, int internal, int width, int height, int border,
			int format, int type, Buffer pixels) {
		gl.texImage2D(target, level, internal, width, height, format, type, bytes(pixels));
	}

	public static void glTexSubImage2D(int target, int level, int x, int y, int width, int height, int format,
			int type, Buffer pixels) {
		gl.texSubImage2D(target, level, x, y, width, height, format, type, bytes(pixels));
	}

	public static void glPixelStorei(int name, int value) {
		gl.pixelStorei(name, value);
	}

	static Uint8Array bytes(Buffer buffer) {
		return buffer == null ? null : Uint8Array.fromJavaBuffer(buffer);
	}

	public static void glVertexAttribPointer(int location, int size, int type, boolean normalized, int stride,
			Buffer corners) {
		gl.setCorners(location, bytes(corners));
	}

	public static void glGetShaderiv(int shader, int name, int[] values, int at) {
		values[at] = gl.getShaderParameter(shader, name);
	}

	public static void glGetProgramiv(int program, int name, int[] values, int at) {
		values[at] = gl.getProgramParameter(program, name);
	}

	public static String glGetActiveUniform(int program, int index, int[] size, int atSize, int[] type, int atType) {
		size[atSize] = gl.getUniformSize(program, index);
		type[atType] = gl.getUniformType(program, index);
		return gl.getUniformName(program, index);
	}

	public static void glUniform1iv(int location, int count, int[] values, int from) {
		gl.uniform1iv(location, count, values, from);
	}

	public static void glUniform2fv(int location, int count, float[] values, int from) {
		gl.uniform2fv(location, count, values, from);
	}

	public static void glUniform3fv(int location, int count, float[] values, int from) {
		gl.uniform3fv(location, count, values, from);
	}

	public static void glUniform4fv(int location, int count, float[] values, int from) {
		gl.uniform4fv(location, count, values, from);
	}

	public static void glUniformMatrix2fv(int location, int count, boolean transpose, float[] values, int from) {
		gl.uniformMatrix2fv(location, count, transpose, values, from);
	}

	public static void glUniformMatrix3fv(int location, int count, boolean transpose, float[] values, int from) {
		gl.uniformMatrix3fv(location, count, transpose, values, from);
	}

	/** Waits for the GPU: the engine asks where a world's window starts. Thumbnails and sound a page has not. */
	public static void glReadPixels(int x, int y, int width, int height, int format, int type, Buffer to) {
		gl.readPixels(x, y, width, height, format, type, bytes(to));
	}

	// Buffers, as vertex draws and tiles have them.

	public static void glGenBuffers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createBuffer();
		}
	}

	public static void glDeleteBuffers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteBuffer(names[i]);
		}
	}

	public static void glBindBuffer(int target, int buffer) {
		gl.bindBuffer(target, buffer);
	}

	public static void glBufferData(int target, int size, Buffer data, int usage) {
		if (data == null) {
			gl.bufferData(target, size, usage);
		} else {
			gl.bufferData(target, bytes(data), usage);
		}
	}

	public static void glVertexAttribPointer(int location, int size, int type, boolean normalized, int stride,
			int offset) {
		gl.vertexAttribPointer(location, size, type, normalized, stride, offset);
	}

	public static void glVertexAttrib1f(int location, float value) {
		gl.vertexAttrib1f(location, value);
	}

	public static void glDrawElements(int mode, int count, int type, int offset) {
		gl.drawElements(mode, count, type, offset);
	}
}
