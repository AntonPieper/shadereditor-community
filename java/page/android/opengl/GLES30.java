package android.opengl;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** What OpenGL ES 3 adds. */
public class GLES30 extends GLES20 {
	public static final int GL_READ_FRAMEBUFFER = 0x8CA8;
	public static final int GL_ANY_SAMPLES_PASSED = 0x8C2F;
	public static final int GL_COPY_READ_BUFFER = 0x8F36;
	public static final int GL_COPY_WRITE_BUFFER = 0x8F37;
	public static final int GL_DYNAMIC_COPY = 0x88EA;
	public static final int GL_INTERLEAVED_ATTRIBS = 0x8C8C;
	public static final int GL_MAP_READ_BIT = 0x0001;
	public static final int GL_MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS = 0x8C8A;
	public static final int GL_MINOR_VERSION = 0x821C;
	public static final int GL_PIXEL_PACK_BUFFER = 0x88EB;
	public static final int GL_PRIMITIVE_RESTART_FIXED_INDEX = 0x8D69;
	public static final int GL_QUERY_RESULT = 0x8866;
	public static final int GL_QUERY_RESULT_AVAILABLE = 0x8867;
	public static final int GL_R16UI = 0x8234;
	public static final int GL_R8UI = 0x8232;
	public static final int GL_RASTERIZER_DISCARD = 0x8C89;
	public static final int GL_STREAM_READ = 0x88E1;
	public static final int GL_SYNC_FLUSH_COMMANDS_BIT = 0x0001;
	public static final int GL_SYNC_GPU_COMMANDS_COMPLETE = 0x9117;
	public static final int GL_TIMEOUT_EXPIRED = 0x911B;
	public static final int GL_TRANSFORM_FEEDBACK_BUFFER = 0x8C8E;
	public static final int GL_COLOR = 0x1800;
	public static final int GL_COMPARE_REF_TO_TEXTURE = 0x884E;
	public static final int GL_DRAW_FRAMEBUFFER = 0x8CA9;
	public static final int GL_HALF_FLOAT = 0x140B;
	public static final int GL_INT_SAMPLER_2D = 0x8DCA;
	public static final int GL_INT_SAMPLER_2D_ARRAY = 0x8DCF;
	public static final int GL_INT_SAMPLER_3D = 0x8DCB;
	public static final int GL_INT_SAMPLER_CUBE = 0x8DCC;
	public static final int GL_MAX_COLOR_ATTACHMENTS = 0x8CDF;
	public static final int GL_MAX_DRAW_BUFFERS = 0x8824;
	public static final int GL_NONE = 0;
	public static final int GL_R16F = 0x822D;
	public static final int GL_R32F = 0x822E;
	public static final int GL_R32UI = 0x8236;
	public static final int GL_R8 = 0x8229;
	public static final int GL_RED = 0x1903;
	public static final int GL_RED_INTEGER = 0x8D94;
	public static final int GL_RG = 0x8227;
	public static final int GL_RG16F = 0x822F;
	public static final int GL_RG32F = 0x8230;
	public static final int GL_RG32UI = 0x823C;
	public static final int GL_RG8 = 0x822B;
	public static final int GL_RGBA16F = 0x881A;
	public static final int GL_RGBA32F = 0x8814;
	public static final int GL_RGBA32UI = 0x8D70;
	public static final int GL_RGBA8 = 0x8058;
	public static final int GL_RGBA8I = 0x8D8E;
	public static final int GL_RGBA8UI = 0x8D7C;
	public static final int GL_RGBA_INTEGER = 0x8D99;
	public static final int GL_RG_INTEGER = 0x8228;
	public static final int GL_SAMPLER_2D_ARRAY = 0x8DC1;
	public static final int GL_SAMPLER_2D_ARRAY_SHADOW = 0x8DC4;
	public static final int GL_SAMPLER_2D_SHADOW = 0x8B62;
	public static final int GL_SAMPLER_3D = 0x8B5F;
	public static final int GL_SAMPLER_CUBE_SHADOW = 0x8DC5;
	public static final int GL_TEXTURE_2D_ARRAY = 0x8C1A;
	public static final int GL_TEXTURE_3D = 0x806F;
	public static final int GL_TEXTURE_BASE_LEVEL = 0x813C;
	public static final int GL_TEXTURE_COMPARE_FUNC = 0x884D;
	public static final int GL_TEXTURE_COMPARE_MODE = 0x884C;
	public static final int GL_TEXTURE_MAX_LEVEL = 0x813D;
	public static final int GL_UNSIGNED_INT_SAMPLER_2D = 0x8DD2;
	public static final int GL_UNSIGNED_INT_SAMPLER_2D_ARRAY = 0x8DD7;
	public static final int GL_UNSIGNED_INT_SAMPLER_3D = 0x8DD3;
	public static final int GL_UNSIGNED_INT_SAMPLER_CUBE = 0x8DD4;

	public static void glTexImage3D(int target, int level, int internal, int width, int height, int depth, int border,
			int format, int type, Buffer pixels) {
		gl.texImage3D(target, level, internal, width, height, depth, format, type, bytes(pixels));
	}

	public static void glTexStorage2D(int target, int levels, int internal, int width, int height) {
		gl.texStorage2D(target, levels, internal, width, height);
	}

	public static void glGenSamplers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createSampler();
		}
	}

	public static void glDeleteSamplers(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteSampler(names[i]);
		}
	}

	public static void glSamplerParameteri(int sampler, int name, int value) {
		gl.samplerParameteri(sampler, name, value);
	}

	public static void glBindSampler(int unit, int sampler) {
		gl.bindSampler(unit, sampler);
	}

	public static void glUniform1ui(int location, int value) {
		gl.uniform1ui(location, value);
	}

	public static void glDrawArraysInstanced(int mode, int first, int count, int copies) {
		gl.drawArraysInstanced(mode, first, count, copies);
	}

	public static void glClearBufferfv(int buffer, int location, float[] values, int from) {
		gl.clearBufferfv(buffer, location, values, from);
	}

	public static void glClearBufferuiv(int buffer, int location, int[] values, int from) {
		gl.clearBufferuiv(buffer, location, values, from);
	}

	public static void glBlitFramebuffer(int left, int bottom, int right, int top, int toLeft, int toBottom,
			int toRight, int toTop, int mask, int filter) {
		gl.blitFramebuffer(left, bottom, right, top, toLeft, toBottom, toRight, toTop, mask, filter);
	}

	public static void glDrawBuffers(int count, int[] buffers, int from) {
		gl.drawBuffers(count, buffers, from);
	}

	// Vertex arrays, queries, fences, transform feedback and reading back.

	public static void glGenVertexArrays(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createVertexArray();
		}
	}

	public static void glDeleteVertexArrays(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteVertexArray(names[i]);
		}
	}

	public static void glBindVertexArray(int array) {
		gl.bindVertexArray(array);
	}

	public static void glGenQueries(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			names[i] = gl.createQuery();
		}
	}

	public static void glDeleteQueries(int count, int[] names, int from) {
		for (int i = from; i < from + count; ++i) {
			gl.deleteQuery(names[i]);
		}
	}

	public static void glBeginQuery(int target, int query) {
		gl.beginQuery(target, query);
	}

	public static void glEndQuery(int target) {
		gl.endQuery(target);
	}

	public static void glGetQueryObjectuiv(int query, int name, int[] values, int at) {
		values[at] = gl.getQueryParameter(query, name);
	}

	/** A fence is a number here, as every object; Android's is a long. */
	public static long glFenceSync(int condition, int flags) {
		return gl.fenceSync(condition, flags);
	}

	public static int glClientWaitSync(long fence, int flags, long timeout) {
		return gl.clientWaitSync((int) fence, flags);
	}

	public static void glDeleteSync(long fence) {
		gl.deleteSync((int) fence);
	}

	public static void glBindBufferBase(int target, int index, int buffer) {
		gl.bindBufferBase(target, index, buffer);
	}

	public static void glTransformFeedbackVaryings(int program, String[] names, int mode) {
		gl.transformFeedbackVaryings(program, String.join("\n", names), mode);
	}

	public static void glBeginTransformFeedback(int mode) {
		gl.beginTransformFeedback(mode);
	}

	public static void glEndTransformFeedback() {
		gl.endTransformFeedback();
	}

	public static void glCopyBufferSubData(int from, int to, int fromAt, int toAt, int size) {
		gl.copyBufferSubData(from, to, fromAt, toAt, size);
	}

	/** Into the bound pack buffer, at an offset. */
	/** Only the app's look at a value asks, which a page does not have. */
	public static void glReadBuffer(int buffer) {
		throw new UnsupportedOperationException("glReadBuffer");
	}

	public static void glReadPixels(int x, int y, int width, int height, int format, int type, int offset) {
		gl.readPixelsIntoBuffer(x, y, width, height, format, type, offset);
	}

	/** WebGL maps nothing: the bytes are copied out, and stay what they were until the buffer is unmapped. */
	public static Buffer glMapBufferRange(int target, int offset, int size, int access) {
		ByteBuffer copy = ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder());
		gl.getBufferSubData(target, offset, bytes(copy));
		return copy;
	}

	public static boolean glUnmapBuffer(int target) {
		return true;
	}
}
