import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The main bundle (~210 KB gzipped) is cached on staff tablets; admin screens load separately.
  build: { chunkSizeWarningLimit: 800 },
  server: {
    port: 5173,
    // The API runs separately in development; same origin in production.
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/socket.io': { target: 'http://127.0.0.1:3000', ws: true },
    },
  },
});
