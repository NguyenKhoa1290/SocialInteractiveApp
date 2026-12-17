// WebGL2 adapter for igv's FSRCNNX x2 8-0-4-1 (LGPL-3.0-or-later).
// Original weights and license: /upscalers/FSRCNNX_x2_8-0-4-1.glsl.
// Changes: mpv hook bindings -> GLSL ES 3.00, FP16 feature textures,
// six reusable feature buffers, RGB/luma conversion and fractional output sizing.
import { upscaleOutputSize, type UpscaleResolution } from "./upscaleSizing";

let sourcePromise: Promise<string> | undefined;
export function loadFsrcnnSource() {
  sourcePromise ??= fetch(`${import.meta.env.BASE_URL}upscalers/FSRCNNX_x2_8-0-4-1.glsl`)
    .then(async (r) => {
      if (!r.ok) throw new Error("FSRCNNX model unavailable");
      const source = await r.text();
      if (!source.includes("//!SAVE SUBCONV1")) throw new Error("Invalid FSRCNNX model");
      return source;
    }).catch((err) => { sourcePromise = undefined; throw err; });
  return sourcePromise;
}

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const header = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 inputSize;
uniform vec2 outputSize;
out vec4 color;
const vec3 lumaWeights = vec3(0.2126, 0.7152, 0.0722);
`;
// Upstream's channel ordering is x*2+y, rather than the usual y*2+x.
const aggregate = header + `
uniform sampler2D tex_SUBCONV1;
uniform sampler2D tex_LUMA;
float reconstructed(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(inputSize)*2-1);
  vec4 values = texelFetch(tex_SUBCONV1, p/2, 0);
  return values[(p.x%2)*2 + p.y%2];
}
void main() {
  vec2 uv = gl_FragCoord.xy / outputSize;
  vec2 p = uv*inputSize*2.0-0.5;
  ivec2 base = ivec2(floor(p)); vec2 f = fract(p);
  float y = mix(mix(reconstructed(base), reconstructed(base+ivec2(1,0)), f.x),
    mix(reconstructed(base+ivec2(0,1)), reconstructed(base+ivec2(1,1)), f.x), f.y);
  vec3 rgb = texture(tex_LUMA, uv).rgb;
  color = vec4(clamp(rgb + vec3(y-dot(rgb,lumaWeights)), 0.0, 1.0), 1.0);
}`;

export function createFsrcnnRenderer(canvas: HTMLCanvasElement, model: string) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 unavailable");
  const textures: WebGLTexture[] = [], programs: WebGLProgram[] = [], shaders: WebGLShader[] = [];
  let framebuffer: WebGLFramebuffer | null = null, vao: WebGLVertexArrayObject | null = null;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    textures.forEach((t) => gl.deleteTexture(t));
    programs.forEach((p) => gl.deleteProgram(p)); shaders.forEach((s) => gl.deleteShader(s));
    gl.deleteFramebuffer(framebuffer); gl.deleteVertexArray(vao);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
  try {
    // Signed feature values must survive intermediate writes; RGBA8 clips them.
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("Float render targets unavailable");
    function shader(type: number, code: string) {
      const s = gl!.createShader(type);
      if (!s) throw new Error("Shader allocation failed");
      shaders.push(s); gl!.shaderSource(s, code); gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error("FSRCNNX shader compilation failed");
      return s;
    }
    const vs = shader(gl.VERTEX_SHADER, vertex);
    function program(code: string, binds: string[]) {
      const p = gl!.createProgram();
      if (!p) throw new Error("Program allocation failed");
      programs.push(p); gl!.attachShader(p, vs); gl!.attachShader(p, shader(gl!.FRAGMENT_SHADER, code)); gl!.linkProgram(p);
      if (!gl!.getProgramParameter(p, gl!.LINK_STATUS)) throw new Error("FSRCNNX program link failed");
      return { p, binds, samplers: binds.map((name) => gl!.getUniformLocation(p, `tex_${name}`)),
        input: gl!.getUniformLocation(p, "inputSize"), output: gl!.getUniformLocation(p, "outputSize") };
    }
    const parts = model.split("//!HOOK LUMA").slice(1);
    if (parts.length !== 14) throw new Error("Unexpected FSRCNNX pass count");
    const passes = parts.slice(0, -1).map((part) => {
      const binds = [...part.matchAll(/\/\/!BIND (\w+)/g)].map((m) => m[1]);
      const save = part.match(/\/\/!SAVE (\w+)/)?.[1];
      if (!save) throw new Error("Missing FSRCNNX output");
      const functions = binds.map((name) => `uniform sampler2D tex_${name};
        vec4 ${name}_texOff(vec2 off) {
          vec4 v = texelFetch(tex_${name}, clamp(ivec2(gl_FragCoord.xy)+ivec2(off), ivec2(0), ivec2(inputSize)-1), 0);
          return ${name === "LUMA" ? "vec4(dot(v.rgb,lumaWeights),0.0,0.0,1.0)" : "v"};
        }`).join("\n");
      const body = part.slice(part.indexOf("vec4 hook()"))
        .replace(/_texOff\(0\)/g, "_texOff(vec2(0.0))");
      return { ...program(header + functions + body + "\nvoid main() { color = hook(); }", binds), save };
    });
    const finish = program(aggregate, ["SUBCONV1", "LUMA"]);
    const slots: Record<string, number> = { FEATURE1: 0, FEATURE2: 1, MODEL21: 2, MODEL22: 3, MODEL1: 4, MODEL2: 5, RES1: 2, RES2: 3, SUBCONV1: 4 };
    function texture(linear = false) {
      const t = gl!.createTexture();
      if (!t) throw new Error("Texture allocation failed");
      textures.push(t); gl!.bindTexture(gl!.TEXTURE_2D, t);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, linear ? gl!.LINEAR : gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, linear ? gl!.LINEAR : gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      return t;
    }
    const input = texture(true), features = Array.from({ length: 6 }, () => texture());
    framebuffer = gl.createFramebuffer(); vao = gl.createVertexArray();
    if (!framebuffer || !vao) throw new Error("Framebuffer allocation failed");
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, viewport[0], viewport[1]);
    let allocatedWidth = 0, allocatedHeight = 0;
    function execute(pass: ReturnType<typeof program>, width: number, height: number) {
      gl!.useProgram(pass.p); gl!.uniform2f(pass.input, allocatedWidth, allocatedHeight); gl!.uniform2f(pass.output, width, height);
      pass.binds.forEach((name, unit) => {
        gl!.activeTexture(gl!.TEXTURE0 + unit);
        gl!.bindTexture(gl!.TEXTURE_2D, name === "LUMA" ? input : features[slots[name]]);
        gl!.uniform1i(pass.samplers[unit], unit);
      });
      gl!.viewport(0, 0, width, height); gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }
    return {
      dispose,
      draw(source: TexImageSource, sourceWidth: number, sourceHeight: number, target: UpscaleResolution) {
        if (disposed || gl.isContextLost()) throw new Error("WebGL context lost");
        if (sourceWidth > limit || sourceHeight > limit) throw new Error("Source exceeds GPU limits");
        const size = upscaleOutputSize(sourceWidth, sourceHeight, target, limit);
        if (size.height <= sourceHeight) return null;
        if (canvas.width !== size.width || canvas.height !== size.height) { canvas.width = size.width; canvas.height = size.height; }
        gl.bindVertexArray(vao); gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        if (allocatedWidth !== sourceWidth || allocatedHeight !== sourceHeight) {
          for (const t of features) {
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sourceWidth, sourceHeight, 0, gl.RGBA, gl.HALF_FLOAT, null);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("FSRCNNX framebuffer incomplete");
          }
          allocatedWidth = sourceWidth; allocatedHeight = sourceHeight;
        }
        gl.bindTexture(gl.TEXTURE_2D, input); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("Frame upload rejected");
        for (const pass of passes) {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, features[slots[pass.save]], 0);
          execute(pass, sourceWidth, sourceHeight);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); execute(finish, size.width, size.height);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("FSRCNNX rendering failed");
        return size;
      },
    };
  } catch (err) { dispose(); throw err; }
}
