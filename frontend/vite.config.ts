import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const envDir = path.resolve(__dirname, '..');
  const env = loadEnv(mode, envDir, 'VITE_');
  const desktopPort = process.env.WAILS_VITE_PORT;
  return {
    envDir,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '/wails/runtime.js': path.resolve(__dirname, 'src/lib/wails.ts'),
      },
    },
    server: {
      port: Number(desktopPort || env.VITE_APP_DEFAULT_PORT || 3000),
      strictPort: !!desktopPort,
      host: desktopPort ? '127.0.0.1' : '0.0.0.0',
      hmr: process.env.DISABLE_HMR === 'true' ? false : desktopPort
        ? { protocol: 'ws', host: '127.0.0.1', port: Number(desktopPort) }
        : true,
    },
    base: './',
    build: {
      target: 'es2022',
      outDir: 'dist',
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
        },
      },
    },
  };
});
