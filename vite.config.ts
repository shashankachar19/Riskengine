import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000';
const wsProxyTarget = proxyTarget.replace(/^http/, 'ws');

const backendProxy = {
  '/api': {
    target: proxyTarget,
    changeOrigin: true,
    headers: {
      origin: 'http://localhost:5173',
    },
  },
  '/ws': {
    target: wsProxyTarget,
    ws: true,
    changeOrigin: true,
    headers: {
      origin: 'http://localhost:5173',
    },
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    host: true,
    allowedHosts: true,
    proxy: backendProxy,
  },
  preview: {
    host: true,
    allowedHosts: true,
    proxy: backendProxy,
  },
})
