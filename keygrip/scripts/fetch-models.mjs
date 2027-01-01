// Downloads the three open vision models Keygrip runs in the browser, and copies their runtime.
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
const sha = (b) => createHash('sha256').update(b).digest('hex');

await mkdir(join(root, 'public/models'), { recursive: true });
await mkdir(join(root, 'public/ort'), { recursive: true });
await copyFile(join(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'), join(root, 'public/ort/ort-wasm-simd-threaded.wasm'));
await copyFile(join(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'), join(root, 'public/ort/ort-wasm-simd-threaded.mjs'));

await Promise.all(MODELS.map(async ([name, url, want]) => {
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
}));
