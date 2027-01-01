// Downloads the open models Keygrip runs in the browser (three for vision, one for speech), and copies their runtime.
// Safe to run again: files that are already correct are left alone.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HF = 'https://huggingface.co';
const MODELS = [
  // Depth Anything V2 Small, Apache-2.0
  ['depth.onnx', `${HF}/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx`, 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d'],
  // MI-GAN inpainting, MIT
  ['migan.onnx', `${HF}/andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx`, '6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b'],
  // U-2-Net (small), Apache-2.0
  ['u2netp.onnx', `${HF}/BritishWerewolf/U-2-Netp/resolve/main/onnx/model.onnx`, '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'],
];
// Kokoro 82M speech with word timing, Apache-2.0. Kept in parts, because some hosts refuse single files this large.
const VOICE = { url: `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model_quantized.onnx`, sha: 'c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c', part: 31_000_000, parts: ['voice-0.bin', 'voice-1.bin', 'voice-2.bin'] };
const sha = (b) => createHash('sha256').update(b).digest('hex');

await mkdir(join(root, 'public/models'), { recursive: true });
await mkdir(join(root, 'public/ort'), { recursive: true });
await copyFile(join(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'), join(root, 'public/ort/ort-wasm-simd-threaded.wasm'));
await copyFile(join(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'), join(root, 'public/ort/ort-wasm-simd-threaded.mjs'));

async function voice() {
  const paths = VOICE.parts.map((p) => join(root, 'public/models', p)), have = await Promise.all(paths.map((p) => readFile(p))).then((l) => sha(Buffer.concat(l)), () => null);
  if (have === VOICE.sha) return console.log('voice is ready');
  console.log('voice downloading');
  const res = await fetch(VOICE.url);
  if (!res.ok) throw new Error(`voice: ${VOICE.url} answered ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (sha(body) !== VOICE.sha) throw new Error('voice: the download does not match its checksum, so it was not saved');
  await Promise.all(paths.map(async (path, i) => { await writeFile(`${path}.part`, body.subarray(i * VOICE.part, (i + 1) * VOICE.part)); await rename(`${path}.part`, path); }));
  console.log(`voice saved, ${(body.length / 1e6).toFixed(1)} MB`);
}

await Promise.all([voice(), ...MODELS.map(async ([name, url, want]) => {
  const path = join(root, 'public/models', name);
  const have = await readFile(path).then(sha, () => null);
  if (have === want) return console.log(`${name} is ready`);
  console.log(`${name} downloading`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: ${url} answered ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (sha(body) !== want) throw new Error(`${name}: the download does not match its checksum, so it was not saved`);
  await writeFile(`${path}.part`, body);
  await rename(`${path}.part`, path);
  console.log(`${name} saved, ${(body.length / 1e6).toFixed(1)} MB`);
})]);
