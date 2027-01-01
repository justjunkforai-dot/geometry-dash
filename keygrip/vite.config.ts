import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Lets the browser share memory between threads, which makes depth estimation several times faster. */
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };
const api = { target: process.env.KEYGRIP_API ?? 'http://127.0.0.1:8787', changeOrigin: false };

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  server: { port: 5173, headers: isolation, proxy: { '/api': api, '/media': api } },
  preview: { headers: isolation },
  optimizeDeps: { include: ['onnxruntime-web/wasm'] },
});
