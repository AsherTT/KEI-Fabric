import { fileURLToPath, URL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { defineConfig, normalizePath, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function homeMotionMedia(): Plugin {
  const motion = normalizePath(fileURLToPath(new URL('./prototypes/homepage/hear-motion.js', import.meta.url)))
  return {
    name: 'kei-home-motion-media',
    enforce: 'pre',
    async generateBundle() {
      for (const name of ['Lenis-LICENSE.txt', 'Manrope-OFL.txt', 'Noto-Sans-SC-OFL.txt']) {
        const source = await readFile(new URL('./prototypes/homepage/assets/' + name, import.meta.url))
        this.emitFile({ type: 'asset', fileName: 'assets/' + name, source })
      }
    },
    transform(code, id) {
      if (id !== motion) return
      // Keep the approved motion code and resolve its media through the product build.
      const urls = code
        .replace(/'home\/(?:evaluation\/[a-z]+\.(?:png|mp4)|door-paint\/field\.png)'/g, 'homeMedia($&)')
        .replace("'home/evaluation/' + scene + '.mp4'", "homeMedia('home/evaluation/' + scene + '.mp4')")
        .replace("'home/evaluation/' + scenes[index] + '.png'", "homeMedia('home/evaluation/' + scenes[index] + '.png')")
      return { code: "import { homeMedia } from '/src/features/home/media'\n" + urls, map: null }
    },
  }
}

export default defineConfig({
  plugins: [homeMotionMedia(), react(), tailwindcss()],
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
