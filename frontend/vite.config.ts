import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      define: {
        global: 'globalThis'
      },
      plugins: [nodePolyfills({
        globals: {
          Buffer: true,
          global: true,
          process: true
        }
      }), react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
          buffer: 'buffer'
        }
      },
      optimizeDeps: {
        include: ['buffer']
      }
    };
});
