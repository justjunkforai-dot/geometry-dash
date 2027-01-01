/**
 * Turns the canvas into NV12 in limited-range BT.709 on the GPU.
 *
 * Handing the canvas straight to the encoder works, but browsers then write full-range video with an sRGB transfer tag.
 * Phones, televisions and social networks often ignore those flags and show crushed blacks. Limited BT.709 is what every
 * camera and editor writes, so it looks the same everywhere.
 */

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

/** Four bytes per output pixel: the top rows carry brightness, the rows below carry interleaved colour at half size. */
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D picture;
uniform ivec2 size;
out vec4 bytes;
const vec3 LUMA = vec3(.2126, .7152, .0722);
float luma(int x, int y) { return dot(texelFetch(picture, ivec2(min(x, size.x - 1), y), 0).rgb, LUMA) * (219. / 255.) + 16. / 255.; }
// Colour samples sit on the left pixel of each pair, as H.264 and friends expect by default.
vec2 chroma(int x, int y) {
  vec2 texel = 1. / vec2(textureSize(picture, 0)), at = vec2(2 * x, 2 * y + 1);
  vec3 c = .5 * (texture(picture, at * texel).rgb + texture(picture, (at + vec2(1, 0)) * texel).rgb);
  float l = dot(c, LUMA);
  return vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748) * (224. / 255.) + 128. / 255.;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int x = p.x * 4, y = p.y - size.y;
  bytes = y < 0 ? vec4(luma(x, p.y), luma(x + 1, p.y), luma(x + 2, p.y), luma(x + 3, p.y))
                : vec4(chroma(p.x * 2, y), chroma(p.x * 2 + 1, y));
}`;

const BT709: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

export interface FrameSource {
  /** Captures the canvas as it is right now. Times are in microseconds. The caller closes the frame. */
  take(timestamp: number, duration: number): Promise<VideoFrame>;
  dispose(): void;
}

/** Lets the page paint and react. A message is used because timers are throttled to once a second in background tabs. */
export function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(null);
  });
}

function converter(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): FrameSource | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const columns = Math.ceil(width / 4), rows = height * 1.5, stride = columns * 4;
  const gl = new OffscreenCanvas(columns, rows).getContext('webgl2', { alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.uniform2i(gl.getUniformLocation(program, 'size'), width, height);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.viewport(0, 0, columns, rows);

  const bytes = new Uint8Array(stride * rows);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gl.createBuffer());
  const layout = [{ offset: 0, stride }, { offset: stride * height, stride }];
  return {
    async take(timestamp, duration) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // A fresh buffer each time: Chrome loses its fast path, and says so in the console, when one is reused.
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes.length, gl.STREAM_READ);
      gl.readPixels(0, 0, columns, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      // Waiting on a fence instead of the read keeps the page alive while the GPU works.
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      while (done && gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) await breathe();
      gl.deleteSync(done);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
      if (gl.isContextLost()) throw new Error('The graphics card was reset during the export. Please try again.');
      return new VideoFrame(bytes, { format: 'NV12', codedWidth: width, codedHeight: height, timestamp, duration, layout, colorSpace: BT709 });
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/** Width and height must be even; an odd last row or column of the canvas is left out. */
export async function frameSource(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): Promise<FrameSource> {
  const gpu = converter(canvas, width, height);
  if (gpu) {
    // Not every WebCodecs implementation accepts raw NV12, so ask once before relying on it.
    try { (await gpu.take(0, 1)).close(); return gpu; } catch { gpu.dispose(); }
  }
  return {
    take: async (timestamp, duration) => new VideoFrame(canvas, { timestamp, duration, alpha: 'discard', visibleRect: { x: 0, y: 0, width, height } }),
    dispose() {},
  };
}
