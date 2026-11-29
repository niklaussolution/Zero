import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React console is built into server/public/dashboard, so the existing
// Node server can serve it without a second process in production.
export default defineConfig({
  plugins: [react()],
  base: '/dashboard/',
  build: {
    outDir: '../server/public/dashboard',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/d': 'http://localhost:8080',
      '/download': 'http://localhost:8080',
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
});
