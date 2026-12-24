package android.opengl;

import java.nio.Buffer;

/** What OpenGL ES 3 adds. */
public class GLES30 extends GLES20 {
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
}
