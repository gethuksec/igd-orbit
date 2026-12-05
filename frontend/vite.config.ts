import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Exclude test files from build
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
    },
  },
  server: {
    port: 5173,
    // Dev behind NPM (igd.ad8ya.cloud / igd.homelab): allow the proxy domains.
    // (dev-server-only option — ignored by `vite build`, prod unaffected.)
    allowedHosts: ['igd.ad8ya.cloud', 'igd.homelab'],
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
