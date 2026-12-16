import { DISPLAY, VERTEX, trace } from "./glassShader";

const SAMPLES = 96; // frames averaged into the finished, still picture
const NUMBER_COLUMNS = 8;
const CELL = { width: 256, height: 154 };

export type GlassBlock = {
  element: HTMLElement;
  layer: number;
  slot: number;
  turned: boolean;
  color: number;
};

function numberTexture(gl: WebGL2RenderingContext, count: number) {
  const rows = Math.ceil(count / NUMBER_COLUMNS);
  const canvas = document.createElement("canvas");
  canvas.width = NUMBER_COLUMNS * CELL.width;
  canvas.height = rows * CELL.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${CELL.height * 0.68}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (let i = 0; i < count; i++) {
    ctx.fillText(
      String(i + 1),
      ((i % NUMBER_COLUMNS) + 0.5) * CELL.width,
      (Math.floor(i / NUMBER_COLUMNS) + 0.745) * CELL.height,
    );
  }
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { texture, rows };
}

function createProgram(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

/**
 * Draws the tower into `canvas`. Positions come from each block's `--out`,
 * which CSS animates. Frames are only drawn after `wake()`: at low resolution
 * while something moves, then sharpening until the still picture is finished.
 * Returns null where the browser can't do it.
 */
export function createGlassRenderer(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  blocks: GlassBlock[],
  /** Height of the stage and of the floor within it, in block widths */
  layout: { height: number; base: number },
  onReady: () => void,
  onFail: () => void,
) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
  });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;

  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const tracer = createProgram(gl, trace(blocks.length));
  const display = createProgram(gl, DISPLAY);
  const numbers = numberTexture(gl, blocks.length);
  const image = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!uniforms.has(name))
      uniforms.set(name, gl.getUniformLocation(tracer, name));
    return uniforms.get(name)!;
  };

  let frame = 0;
  let request = 0;
  let sample = 0;
  let ready = false;
  let stopped = false;
  let outs: number[] = [];
  let size = "";

  const fail = () => {
    stopped = true;
    cancelAnimationFrame(request);
    onFail();
  };

  const draw = () => {
    request = 0;
    if (stopped) return;
    if (!ready) {
      // Let the driver compile in the background instead of freezing the page
      if (
        parallel &&
        !gl.getProgramParameter(tracer, parallel.COMPLETION_STATUS_KHR)
      ) {
        request = requestAnimationFrame(draw);
        return;
      }
      if (
        !gl.getProgramParameter(tracer, gl.LINK_STATUS) ||
        !gl.getProgramParameter(display, gl.LINK_STATUS)
      ) {
        console.error(gl.getProgramInfoLog(tracer));
        fail();
        return;
      }
    }

    const nextOuts = blocks.map(
      ({ element }) =>
        parseFloat(getComputedStyle(element).getPropertyValue("--out")) || 0,
    );
    const moving =
      ready && nextOuts.some((out, i) => Math.abs(out - outs[i]) > 1e-4);
    outs = nextOuts;

    const ratio = moving ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const box = canvas.getBoundingClientRect();
    const stageBox = stage.getBoundingClientRect();
    const width = Math.max(1, Math.round(box.width * ratio));
    const height = Math.max(1, Math.round(box.height * ratio));
    const nextSize = `${width}x${height} ${stageBox.height}`;
    if (nextSize !== size) {
      size = nextSize;
      canvas.width = width;
      canvas.height = height;
      gl.bindTexture(gl.TEXTURE_2D, image);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
      sample = 0;
    }
    if (moving) sample = 0;

    const unit = (stageBox.height / layout.height) * ratio;
    const positions = new Float32Array(blocks.length * 4);
    const min = [Infinity, 0, Infinity];
    const max = [-Infinity, 0, -Infinity];
    blocks.forEach(({ layer, slot, turned }, i) => {
      const x = turned ? -outs[i] : slot;
      const z = turned ? slot : outs[i];
      const y = 0.6 * (layer + 0.5);
      positions.set([x, y, z, turned ? 1 : 0], i * 4);
      const halfX = turned ? 1.5 : 0.5;
      const halfZ = turned ? 0.5 : 1.5;
      min[0] = Math.min(min[0], x - halfX);
      max[0] = Math.max(max[0], x + halfX);
      min[2] = Math.min(min[2], z - halfZ);
      max[2] = Math.max(max[2], z + halfZ);
      max[1] = Math.max(max[1], y + 0.3);
    });

    gl.bindVertexArray(vao);
    gl.viewport(0, 0, width, height);
    gl.useProgram(tracer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, numbers.texture);
    gl.uniform1i(uniform("uNumbers"), 0);
    gl.uniform1f(uniform("uRows"), numbers.rows);
    gl.uniform1i(uniform("uCount"), blocks.length);
    gl.uniform1i(uniform("uBounces"), 16);
    gl.uniform1i(uniform("uShadowRays"), 3);
    gl.uniform4fv(uniform("uBlocks"), positions);
    gl.uniform1iv(uniform("uColors"), blocks.map((block) => block.color));
    gl.uniform2f(uniform("uSize"), width, height);
    gl.uniform2f(
      uniform("uCenter"),
      (stageBox.left + stageBox.width / 2 - box.left) * ratio,
      (stageBox.top + stageBox.height / 2 - box.top) * ratio,
    );
    gl.uniform1f(uniform("uUnit"), unit);
    gl.uniform1f(uniform("uBase"), layout.height / 2 - layout.base);
    gl.uniform3fv(uniform("uBoundsMin"), min);
    gl.uniform3fv(uniform("uBoundsMax"), max);

    // Each pass is averaged into the picture so far
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    // A picture starting over gets a few passes at once, to hide the grain
    const passes = sample === 0 ? 3 : 1;
    for (let i = 0; i < passes; i++) {
      sample += 1;
      gl.uniform1ui(uniform("uFrame"), ++frame);
      gl.blendColor(0, 0, 0, 1 / sample);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(display);
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!ready) {
      ready = true;
      onReady();
    }
    if (sample < SAMPLES) request = requestAnimationFrame(draw);
  };

  const wake = () => {
    if (stopped) return;
    // Keep a finished picture: one more pass finds out whether anything moved
    if (sample >= SAMPLES) sample = SAMPLES - 8;
    if (!request) request = requestAnimationFrame(draw);
  };

  const onLost = () => fail();
  canvas.addEventListener("webglcontextlost", onLost);
  const observer = new ResizeObserver(wake);
  observer.observe(stage);
  observer.observe(canvas);
  wake();

  return {
    wake,
    destroy() {
      stopped = true;
      cancelAnimationFrame(request);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.deleteProgram(tracer);
      gl.deleteProgram(display);
      gl.deleteTexture(numbers.texture);
      gl.deleteTexture(image);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteVertexArray(vao);
    },
  };
}
