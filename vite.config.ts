import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type ProxyOptions } from 'vite'

/**
 * The in-game terminal talks to the museum's curl server through `/api/curl/*` (same origin, as
 * that server sends no CORS headers). On Vercel this is a rewrite in vercel.json; here, a proxy.
 */
const curlProxy: Record<string, ProxyOptions> = {
  '/api/curl': {
    target: 'https://musee-futurs-oublies.vercel.app',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api\/curl\/?/, '/'),
  },
}

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), tailwindcss()],
  server: { proxy: curlProxy },
  preview: { proxy: curlProxy },
  build: {
    // the lazy-loaded 3D chunk (three.js) is large by nature
    chunkSizeWarningLimit: 1300,
  },
})
