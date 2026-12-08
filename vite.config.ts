import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const backendProxy = {
  '/api': {
    target: 'http://127.0.0.1:8000',
    changeOrigin: true,
    headers: {
      Origin: 'http://localhost:5173',
    },
  },
  '/ws': {
    target: 'ws://127.0.0.1:8000',
    ws: true,
    changeOrigin: true,
    headers: {
      Origin: 'http://localhost:5173',
    },
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    allowedHosts: true,
    proxy: backendProxy,
  },
  preview: {
    allowedHosts: true,
    proxy: backendProxy,
  },
})
