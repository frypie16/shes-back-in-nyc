import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    // `npm run dev` runs the worker on 8787; the API is proxied so the
    // frontend can call /api/* at the same origin it will have in production.
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
