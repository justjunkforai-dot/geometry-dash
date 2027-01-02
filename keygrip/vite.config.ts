import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Lets the browser share memory between threads, which makes depth estimation several times faster. */
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const api = { target: process.env.KEYGRIP_API ?? 'http://127.0.0.1:8787', changeOrigin: false };

/** The runtime for the models is loaded from public/ort, so the copy that the bundler finds by itself is 15 MB for nothing. */
const once: Plugin = { name: 'one-runtime', enforce: 'post', generateBundle(_, bundle) { for (const f of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(f)) delete bundle[f]; } };

export default defineConfig({
  base: './',
  plugins: [react(), once],
  worker: { format: 'es', plugins: () => [once] },
  build: { target: 'es2023', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  server: { port: 5173, headers: isolation, proxy: { '/api': api, '/media': api } },
  preview: { headers: isolation },
  optimizeDeps: { include: ['onnxruntime-web/wasm'] },
});
