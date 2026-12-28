import { localDemo } from './server/local-demo.mjs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), {
    name:'vangle-private-replay',
    configureServer(server) { server.middlewares.use(localDemo); },
    configurePreviewServer(server) { server.middlewares.use(localDemo); },
  }],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } } },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } } },
  build: { target: 'es2022', sourcemap: true },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
});
