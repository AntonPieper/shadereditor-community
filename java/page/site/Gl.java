package site;

import org.teavm.jso.JSByRef;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Uint8Array;

/**
 * What the app's engine draws with: OpenGL ES 3 as a browser has it (gallery/gl.ts). Objects and places of uniforms
 * are numbers here, as in Android's GLES20.
 */
public interface Gl extends JSObject {
	void activeTexture(int unit);

	void bindTexture(int target, int texture);

	void disable(int what);

	void enable(int what);

	boolean isEnabled(int what);

	void clearColor(float red, float green, float blue, float alpha);

	void clear(int mask);

	void finish();

	void viewport(int x, int y, int width, int height);

	void texParameteri(int target, int name, int value);

	void generateMipmap(int target);

	int getError();

	void bindFramebuffer(int target, int framebuffer);

	void framebufferTexture2D(int target, int attachment, int kind, int texture, int level);

	int checkFramebufferStatus(int target);

	void enableVertexAttribArray(int location);

	void disableVertexAttribArray(int location);

	void blendFuncSeparate(int source, int target, int sourceAlpha, int targetAlpha);

	void drawArrays(int mode, int first, int count);

	void drawArraysInstanced(int mode, int first, int count, int copies);

	int createShader(int type);

	void shaderSource(int shader, String text);

	void compileShader(int shader);

	String getShaderInfoLog(int shader);

	void deleteShader(int shader);

	int createProgram();

	void attachShader(int program, int shader);

	void bindAttribLocation(int program, int location, String name);

	void linkProgram(int program);

	String getProgramInfoLog(int program);

	void deleteProgram(int program);

	void useProgram(int program);

	int getUniformLocation(int program, String name);

	void uniform1i(int location, int value);

	void uniform1f(int location, float value);

	int getInteger(int name);

	void getFloats(int name, @JSByRef float[] values, int at);

	String getExtensions();

	int createTexture();

	void deleteTexture(int texture);

	int createFramebuffer();

	void deleteFramebuffer(int framebuffer);

	int createSampler();

	void deleteSampler(int sampler);

	void samplerParameteri(int sampler, int name, int value);

	void bindSampler(int unit, int sampler);

	/** Without a border. `pixels` may be null. */
	void texImage2D(int target, int level, int internal, int width, int height, int format, int type, Uint8Array pixels);

	/** With all its levels at once, for good. */
	void texStorage2D(int target, int levels, int internal, int width, int height);

	void pixelStorei(int name, int value);

	void texSubImage2D(int target, int level, int x, int y, int width, int height, int format, int type, Uint8Array pixels);

	void texImage3D(int target, int level, int internal, int width, int height, int depth, int format, int type, Uint8Array pixels);

	/** The corners of the one mesh there is. */
	void setCorners(int location, Uint8Array corners);

	int getShaderParameter(int shader, int name);

	int getProgramParameter(int program, int name);

	String getUniformName(int program, int index);

	int getUniformType(int program, int index);

	int getUniformSize(int program, int index);

	void uniform1ui(int location, int value);

	void clearBufferfv(int buffer, int location, @JSByRef(optional = true) float[] values, int from);

	void clearBufferuiv(int buffer, int location, @JSByRef(optional = true) int[] values, int from);

	void blitFramebuffer(int left, int bottom, int right, int top, int toLeft, int toBottom, int toRight, int toTop, int mask, int filter);

	void drawBuffers(int count, @JSByRef(optional = true) int[] buffers, int from);

	void uniform1iv(int location, int count, @JSByRef(optional = true) int[] values, int from);

	void uniform2fv(int location, int count, @JSByRef(optional = true) float[] values, int from);

	void uniform3fv(int location, int count, @JSByRef(optional = true) float[] values, int from);

	void uniform4fv(int location, int count, @JSByRef(optional = true) float[] values, int from);

	void uniformMatrix2fv(int location, int count, boolean transpose, @JSByRef(optional = true) float[] values, int from);

	void uniformMatrix3fv(int location, int count, boolean transpose, @JSByRef(optional = true) float[] values, int from);
}
