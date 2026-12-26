// OpenGL ES 3 for the app's engine (java/page/site/Gl.java), by WebGL 2. Objects and places of uniforms are numbers
// there, 0 and -1 for none. What a browser does not have is made up for here: an external texture, which is what
// Android's cameras draw into, is an ordinary one, and a shader of GLSL ES 1.00 that is refused is tried as 3.00.
/** GL_OES_EGL_image_external. */
const TEXTURE_EXTERNAL = 0x8D65;
const SAMPLER_EXTERNAL = 0x8D66;
/** GL_PRIMITIVE_RESTART_FIXED_INDEX: WebGL 2 has it on for good, and knows no switch for it. */
const PRIMITIVE_RESTART = 0x8D69;
/** GL_MAJOR_VERSION and GL_MINOR_VERSION. */
const MAJOR_VERSION = 0x821B;
const MINOR_VERSION = 0x821C;
/** What the app's drivers know of a context by its name, and here by another. */
const EXTENSIONS = ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear'];
/** The app's camera samplers, by name. */
const EXTERNAL_SAMPLER = /\bsamplerExternalOES\b(\s+(\w+))?/g;
const EXTERNAL_EXTENSION = /^[ \t]*#[ \t]*extension[ \t]+GL_OES_EGL_image_external\w*.*$/mg;
/** Every line stays where it is. */
const withoutExternal = (text) => text.replace(EXTERNAL_EXTENSION, '').replace(EXTERNAL_SAMPLER, 'sampler2D$1');
/**
 * A browser holds GLSL ES 1.00 to the loop rules of its Appendix A and knows no extension of it that became part of
 * 3.00; a phone's driver, on a context of OpenGL ES 3, does neither. The lines keep their numbers.
 */
const liftFragment = (text) => '#version 300 es\nout highp vec4 seFragColor;\n#line 1\n' + text
    .replace(/^[ \t]*#[ \t]*(version|extension)\b.*$/mg, '')
    .replace(/\bgl_FragColor\b/g, 'seFragColor')
    .replace(/\bvarying\b/g, 'in')
    .replace(/\btexture(2D|Cube)Lod(EXT)?\b/g, 'textureLod')
    .replace(/\btexture2DProj\b/g, 'textureProj')
    .replace(/\btexture(2D|Cube)\b/g, 'texture');
const liftVertex = (text) => '#version 300 es\n' + text.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out');
/** Objects of WebGL by the numbers the app has for them. */
class Names {
    objects = [undefined];
    add(object) {
        return this.objects.push(object) - 1;
    }
    get(name) {
        return this.objects[name] ?? null;
    }
    /** Of one that must be there. */
    need(name) {
        const object = this.objects[name];
        if (object === undefined)
            throw new Error(`there is no object ${name}`);
        return object;
    }
    remove(name) {
        const object = this.get(name);
        this.objects[name] = undefined;
        return object;
    }
    nameOf(object) {
        return Math.max(0, this.objects.indexOf(object));
    }
}
export class Gl {
    gl;
    textures = new Names();
    framebuffers = new Names();
    samplers = new Names();
    shaders = new Names();
    programs = new Names();
    locations = [];
    buffers = new Names();
    arrays = new Names();
    queries = new Names();
    syncs = new Names();
    hasCorners = false;
    constructor(gl) {
        this.gl = gl;
        for (const extension of EXTENSIONS)
            gl.getExtension(extension);
    }
    /** The picture that a texture of the app's is. */
    texture(name) {
        return this.textures.get(name);
    }
    // State
    activeTexture(unit) { this.gl.activeTexture(unit); }
    disable(what) { if (what !== PRIMITIVE_RESTART)
        this.gl.disable(what); }
    enable(what) { if (what !== PRIMITIVE_RESTART)
        this.gl.enable(what); }
    isEnabled(what) { return this.gl.isEnabled(what); }
    viewport(x, y, width, height) { this.gl.viewport(x, y, width, height); }
    getError() { return this.gl.getError(); }
    getInteger(name) {
        // WebGL 2 is OpenGL ES 3.0 and has no name for that.
        if (name === MAJOR_VERSION)
            return 3;
        if (name === MINOR_VERSION)
            return 0;
        const value = this.gl.getParameter(name);
        if (name === this.gl.FRAMEBUFFER_BINDING)
            return value ? this.framebuffers.nameOf(value) : 0;
        return Number(value);
    }
    /** Of a parameter that has more numbers than one. */
    getFloats(name, values, at) { values.set(this.gl.getParameter(name), at); }
    /** With GL_ in front of each, as OpenGL has them. */
    getExtensions() {
        return (this.gl.getSupportedExtensions() ?? []).map(name => `GL_${name}`).join(' ');
    }
    // Drawing
    clearColor(red, green, blue, alpha) { this.gl.clearColor(red, green, blue, alpha); }
    clear(mask) { this.gl.clear(mask); }
    blendFuncSeparate(source, target, sourceAlpha, targetAlpha) { this.gl.blendFuncSeparate(source, target, sourceAlpha, targetAlpha); }
    drawArraysInstanced(mode, first, count, copies) { this.gl.drawArraysInstanced(mode, first, count, copies); }
    drawArrays(mode, first, count) { this.gl.drawArrays(mode, first, count); }
    /** The app waits for its first frame. A page does not wait: a heavy shader would hold it up (player.ts). */
    finish() { this.gl.flush(); }
    disableVertexAttribArray(location) { this.gl.disableVertexAttribArray(location); }
    enableVertexAttribArray(location) { this.gl.enableVertexAttribArray(location); }
    setCorners(location, corners) {
        if (this.hasCorners)
            return;
        const { gl } = this;
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
        gl.vertexAttribPointer(location, 2, gl.BYTE, false, 0, 0);
        this.hasCorners = true;
    }
    // Buffers and vertex arrays
    createBuffer() { return this.buffers.add(this.gl.createBuffer()); }
    deleteBuffer(buffer) { this.gl.deleteBuffer(this.buffers.remove(buffer)); }
    bindBuffer(target, buffer) { this.gl.bindBuffer(target, this.buffers.get(buffer)); }
    bindBufferBase(target, index, buffer) { this.gl.bindBufferBase(target, index, this.buffers.get(buffer)); }
    bufferData(target, data, usage) {
        if (typeof data === 'number')
            this.gl.bufferData(target, data, usage);
        else
            this.gl.bufferData(target, data, usage);
    }
    copyBufferSubData(from, to, fromAt, toAt, size) { this.gl.copyBufferSubData(from, to, fromAt, toAt, size); }
    getBufferSubData(target, offset, to) { this.gl.getBufferSubData(target, offset, to); }
    createVertexArray() { return this.arrays.add(this.gl.createVertexArray()); }
    deleteVertexArray(array) { this.gl.deleteVertexArray(this.arrays.remove(array)); }
    bindVertexArray(array) { this.gl.bindVertexArray(this.arrays.get(array)); }
    vertexAttribPointer(location, size, type, normalized, stride, offset) { this.gl.vertexAttribPointer(location, size, type, normalized, stride, offset); }
    vertexAttrib1f(location, value) { this.gl.vertexAttrib1f(location, value); }
    drawElements(mode, count, type, offset) { this.gl.drawElements(mode, count, type, offset); }
    // Queries, fences, captures and reading back
    createQuery() { return this.queries.add(this.gl.createQuery()); }
    deleteQuery(query) { this.gl.deleteQuery(this.queries.remove(query)); }
    beginQuery(target, query) { this.gl.beginQuery(target, this.queries.need(query)); }
    endQuery(target) { this.gl.endQuery(target); }
    getQueryParameter(query, name) { return Number(this.gl.getQueryParameter(this.queries.need(query), name)); }
    fenceSync(condition, flags) {
        const sync = this.gl.fenceSync(condition, flags);
        return sync ? this.syncs.add(sync) : 0;
    }
    clientWaitSync(fence, flags) { return this.gl.clientWaitSync(this.syncs.need(fence), flags, 0); }
    deleteSync(fence) { this.gl.deleteSync(this.syncs.remove(fence)); }
    transformFeedbackVaryings(program, names, mode) { this.gl.transformFeedbackVaryings(this.programs.need(program).handle, names.split('\n'), mode); }
    beginTransformFeedback(mode) { this.gl.beginTransformFeedback(mode); }
    endTransformFeedback() { this.gl.endTransformFeedback(); }
    readPixelsIntoBuffer(x, y, width, height, format, type, offset) { this.gl.readPixels(x, y, width, height, format, type, offset); }
    // Textures
    createTexture() { return this.textures.add(this.gl.createTexture()); }
    deleteTexture(texture) { this.gl.deleteTexture(this.textures.remove(texture)); }
    generateMipmap(target) { this.gl.generateMipmap(target); }
    bindTexture(target, texture) {
        this.gl.bindTexture(target === TEXTURE_EXTERNAL ? this.gl.TEXTURE_2D : target, this.textures.get(texture));
    }
    texParameteri(target, name, value) {
        this.gl.texParameteri(target === TEXTURE_EXTERNAL ? this.gl.TEXTURE_2D : target, name, value);
    }
    texImage2D(target, level, internal, width, height, format, type, pixels) {
        this.gl.texImage2D(target, level, internal, width, height, 0, format, type, this.texels(type, pixels));
    }
    texStorage2D(target, levels, internal, width, height) { this.gl.texStorage2D(target, levels, internal, width, height); }
    pixelStorei(name, value) { this.gl.pixelStorei(name, value); }
    texSubImage2D(target, level, x, y, width, height, format, type, pixels) {
        this.gl.texSubImage2D(target, level, x, y, width, height, format, type, this.texels(type, pixels));
    }
    texImage3D(target, level, internal, width, height, depth, format, type, pixels) {
        this.gl.texImage3D(target, level, internal, width, height, depth, 0, format, type, this.texels(type, pixels));
    }
    /** WebGL wants an array of the type of the texels. */
    texels(type, bytes) {
        if (!bytes)
            return null;
        const { buffer, byteOffset, byteLength } = bytes;
        switch (type) {
            case this.gl.HALF_FLOAT:
            case this.gl.UNSIGNED_SHORT: return new Uint16Array(buffer, byteOffset, byteLength / 2);
            case this.gl.UNSIGNED_INT: return new Uint32Array(buffer, byteOffset, byteLength / 4);
            case this.gl.BYTE: return new Int8Array(buffer, byteOffset, byteLength);
            default: return bytes;
        }
    }
    createSampler() { return this.samplers.add(this.gl.createSampler()); }
    deleteSampler(sampler) { this.gl.deleteSampler(this.samplers.remove(sampler)); }
    samplerParameteri(sampler, name, value) { this.gl.samplerParameteri(this.samplers.need(sampler), name, value); }
    bindSampler(unit, sampler) { this.gl.bindSampler(unit, this.samplers.get(sampler)); }
    // Framebuffers
    clearBufferfv(buffer, location, values, from) { this.gl.clearBufferfv(buffer, location, values, from); }
    clearBufferuiv(buffer, location, values, from) { this.gl.clearBufferuiv(buffer, location, new Uint32Array(values.subarray(from))); }
    blitFramebuffer(left, bottom, right, top, toLeft, toBottom, toRight, toTop, mask, filter) {
        this.gl.blitFramebuffer(left, bottom, right, top, toLeft, toBottom, toRight, toTop, mask, filter);
    }
    createFramebuffer() { return this.framebuffers.add(this.gl.createFramebuffer()); }
    deleteFramebuffer(framebuffer) { this.gl.deleteFramebuffer(this.framebuffers.remove(framebuffer)); }
    bindFramebuffer(target, framebuffer) { this.gl.bindFramebuffer(target, this.framebuffers.get(framebuffer)); }
    checkFramebufferStatus(target) { return this.gl.checkFramebufferStatus(target); }
    framebufferTexture2D(target, attachment, kind, texture, level) {
        this.gl.framebufferTexture2D(target, attachment, kind, this.textures.get(texture), level);
    }
    // Programs
    createShader(type) {
        const handle = this.gl.createShader(type);
        return handle ? this.shaders.add({ handle, type, text: '', isLifted: false }) : 0;
    }
    shaderSource(shader, text) { this.shaders.need(shader).text = text; }
    compileShader(name) {
        const { gl } = this;
        const shader = this.shaders.need(name);
        const text = withoutExternal(shader.text);
        if (this.compiles(shader, text) || shader.type !== gl.FRAGMENT_SHADER || /^\s*#\s*version\s+300\b/m.test(text))
            return;
        shader.isLifted = this.compiles(shader, liftFragment(text));
        // What is told is what is wrong with the author's own text.
        if (!shader.isLifted)
            this.compiles(shader, text);
    }
    compiles({ handle }, text) {
        this.gl.shaderSource(handle, text);
        this.gl.compileShader(handle);
        return Boolean(this.gl.getShaderParameter(handle, this.gl.COMPILE_STATUS));
    }
    getShaderParameter(shader, name) { return Number(this.gl.getShaderParameter(this.shaders.need(shader).handle, name)); }
    getShaderInfoLog(shader) { return plain(this.gl.getShaderInfoLog(this.shaders.need(shader).handle)); }
    deleteShader(shader) { this.gl.deleteShader(this.shaders.remove(shader)?.handle ?? null); }
    createProgram() { return this.programs.add({ handle: this.gl.createProgram(), vertex: null, fragment: null, uniforms: [] }); }
    attachShader(program, name) {
        const to = this.programs.need(program);
        const shader = this.shaders.need(name);
        if (shader.type === this.gl.VERTEX_SHADER)
            to.vertex = shader;
        else
            to.fragment = shader;
        this.gl.attachShader(to.handle, shader.handle);
    }
    bindAttribLocation(program, location, name) { this.gl.bindAttribLocation(this.programs.need(program).handle, location, name); }
    linkProgram(name) {
        const { gl } = this;
        const program = this.programs.need(name);
        const { handle, vertex, fragment } = program;
        // Both have to be of one version.
        if (vertex && fragment?.isLifted)
            this.compiles(vertex, liftVertex(vertex.text));
        gl.linkProgram(handle);
        const count = Number(gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS));
        program.uniforms = Array.from({ length: count }, (_, index) => gl.getActiveUniform(handle, index)).filter(uniform => uniform !== null);
    }
    getProgramParameter(program, name) { return Number(this.gl.getProgramParameter(this.programs.need(program).handle, name)); }
    getProgramInfoLog(program) { return plain(this.gl.getProgramInfoLog(this.programs.need(program).handle)); }
    deleteProgram(program) { this.gl.deleteProgram(this.programs.remove(program)?.handle ?? null); }
    useProgram(program) { this.gl.useProgram(this.programs.get(program)?.handle ?? null); }
    getUniformName(program, index) { return this.uniform(program, index).name; }
    getUniformSize(program, index) { return this.uniform(program, index).size; }
    getUniformType(program, index) {
        const { name, type } = this.uniform(program, index);
        const externals = this.programs.need(program).fragment?.text.matchAll(EXTERNAL_SAMPLER) ?? [];
        return [...externals].some(([, , external]) => external === name) ? SAMPLER_EXTERNAL : type;
    }
    uniform(program, index) {
        const uniform = this.programs.need(program).uniforms[index];
        if (!uniform)
            throw new Error(`there is no uniform ${index}`);
        return uniform;
    }
    getUniformLocation(program, name) {
        const location = this.gl.getUniformLocation(this.programs.need(program).handle, name);
        return location ? this.locations.push(location) - 1 : -1;
    }
    at(location) { return this.locations[location] ?? null; }
    uniform1i(location, value) { this.gl.uniform1i(this.at(location), value); }
    uniform1f(location, value) { this.gl.uniform1f(this.at(location), value); }
    uniform1ui(location, value) { this.gl.uniform1ui(this.at(location), value); }
    drawBuffers(count, buffers, from) { this.gl.drawBuffers([...buffers.subarray(from, from + count)]); }
    uniform1iv(location, count, values, from) { this.gl.uniform1iv(this.at(location), values, from, count); }
    uniform2fv(location, count, values, from) { this.gl.uniform2fv(this.at(location), values, from, count * 2); }
    uniform3fv(location, count, values, from) { this.gl.uniform3fv(this.at(location), values, from, count * 3); }
    uniform4fv(location, count, values, from) { this.gl.uniform4fv(this.at(location), values, from, count * 4); }
    uniformMatrix2fv(location, count, transpose, values, from) { this.gl.uniformMatrix2fv(this.at(location), transpose, values, from, count * 4); }
    uniformMatrix3fv(location, count, transpose, values, from) { this.gl.uniformMatrix3fv(this.at(location), transpose, values, from, count * 9); }
}
/** ANGLE ends a log with a zero. */
const plain = (log) => (log ?? '').replace(/\0/g, '');
