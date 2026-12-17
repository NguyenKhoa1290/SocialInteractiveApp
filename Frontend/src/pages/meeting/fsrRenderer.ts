import { easuShader, rcasShader, vertexShader } from "./fsrShaders";

// Nonstandard source sizes also need an exact 2x target (e.g. 480p -> 960p).
export type UpscaleResolution = number;
export type UpscaleState = { active: boolean; message: string; sourceWidth?: number; sourceHeight?: number };

// FSR 1's intended range is at most 2x per axis; preserve the source aspect.
export function fsrOutputSize(width: number, height: number, target: number, limit = Infinity) {
  const scale = Math.min(target / height, 2, limit / width, limit / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function fsrTargetChoices(width: number, height: number) {
  if (width <= 0 || height <= 0) return [];
  const maxHeight = Math.max(height, fsrOutputSize(width, height, 2160).height);
  return [...new Set([height, ...[240, 360, 480, 540, 720, 1080, 1440, 2160]
    .filter((h) => h > height && h < maxHeight), maxHeight])];
}

export function createFsrRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 unavailable");
  const textures: WebGLTexture[] = [], programs: WebGLProgram[] = [], shaders: WebGLShader[] = [];
  let framebuffer: WebGLFramebuffer | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    textures.forEach((t) => gl.deleteTexture(t));
    programs.forEach((p) => gl.deleteProgram(p));
    shaders.forEach((s) => gl.deleteShader(s));
    gl.deleteFramebuffer(framebuffer); gl.deleteVertexArray(vao);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
  try {
    function shader(type: number, source: string) {
      const s = gl!.createShader(type);
      if (!s) throw new Error("Shader allocation failed");
      shaders.push(s); gl!.shaderSource(s, source); gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error("FSR shader compilation failed");
      return s;
    }
    const vertex = shader(gl.VERTEX_SHADER, vertexShader);
    function program(source: string) {
      const p = gl!.createProgram();
      if (!p) throw new Error("Program allocation failed");
      programs.push(p); gl!.attachShader(p, vertex); gl!.attachShader(p, shader(gl!.FRAGMENT_SHADER, source)); gl!.linkProgram(p);
      if (!gl!.getProgramParameter(p, gl!.LINK_STATUS)) throw new Error("FSR program link failed");
      return { p, input: gl!.getUniformLocation(p, "inputSize"), output: gl!.getUniformLocation(p, "outputSize") };
    }
    const easu = program(easuShader), rcas = program(rcasShader);
    function texture() {
      const t = gl!.createTexture();
      if (!t) throw new Error("Texture allocation failed");
      textures.push(t); gl!.bindTexture(gl!.TEXTURE_2D, t);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.NEAREST);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      return t;
    }
    const input = texture(), intermediate = texture();
    framebuffer = gl.createFramebuffer(); vao = gl.createVertexArray();
    if (!framebuffer || !vao) throw new Error("Framebuffer allocation failed");
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    // Use actual WebGL capabilities, without the app's former 4096px cap.
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, viewport[0], viewport[1]);
    let allocatedWidth = 0, allocatedHeight = 0;
    return {
      dispose,
      draw(source: TexImageSource, sourceWidth: number, sourceHeight: number, target: UpscaleResolution) {
        if (disposed || gl.isContextLost()) throw new Error("WebGL context lost");
        if (sourceWidth > limit || sourceHeight > limit) throw new Error("Source exceeds GPU limits");
        const size = fsrOutputSize(sourceWidth, sourceHeight, target, limit);
        if (size.height <= sourceHeight) return null;
        gl.bindVertexArray(vao); gl.activeTexture(gl.TEXTURE0);
        if (allocatedWidth !== size.width || allocatedHeight !== size.height) {
          canvas.width = size.width; canvas.height = size.height;
          gl.bindTexture(gl.TEXTURE_2D, intermediate);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size.width, size.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, intermediate, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("FSR framebuffer incomplete");
          allocatedWidth = size.width; allocatedHeight = size.height;
        }
        gl.bindTexture(gl.TEXTURE_2D, input);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        // May throw SecurityError for native cross-origin or protected video.
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("Frame upload rejected");
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.viewport(0, 0, size.width, size.height);
        gl.useProgram(easu.p); gl.uniform2f(easu.input, sourceWidth, sourceHeight); gl.uniform2f(easu.output, size.width, size.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, intermediate);
        gl.useProgram(rcas.p); gl.uniform2f(rcas.input, size.width, size.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (gl.getError() !== gl.NO_ERROR) throw new Error("FSR rendering failed");
        return size;
      },
    };
  } catch (err) { dispose(); throw err; }
}
