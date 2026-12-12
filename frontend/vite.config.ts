import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { precompress } from './build-plugins/precompress';

const apiPort = process.env.VITE_API_PORT || '3000';

export default defineConfig({
  base: '/register/',
  // precompress: .br/.gz beside the built files, which Rails serves as is (build-plugins/precompress.ts).
  plugins: [react(), precompress()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: `http://localhost:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../public/register',
    emptyOutDir: true,
  },
});
