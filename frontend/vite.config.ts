import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5187,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.KEI_HUB_API_TARGET ?? 'http://127.0.0.1:8187',
      },
    },
  },
})
