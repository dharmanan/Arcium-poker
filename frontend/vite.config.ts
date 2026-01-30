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
        proxy: {
          '/api/bot-worker': {
            target: 'http://localhost:8787',
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/api\/bot-worker/, ''),
          },
        },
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
      build: {
        rollupOptions: {
          output: {
            manualChunks: {
              react: ['react', 'react-dom'],
              solana: [
                '@coral-xyz/anchor',
                '@solana/web3.js',
                '@solana/spl-token',
                '@arcium-hq/client'
              ],
              ui: ['framer-motion', 'lucide-react']
            }
          }
        }
      },
      optimizeDeps: {
        include: ['buffer']
      }
    };
});
