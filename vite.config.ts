import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Connect, type Plugin } from 'vite'
import { CLI_HEADERS, handleCliRequest } from './src/lib/curl'

/** Same behaviour as `middleware.ts` on Vercel, for `npm run dev` and `npm run preview`. */
function curlEndpoint(): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const reply = handleCliRequest(new URL(req.url ?? '/', 'http://localhost'), req.headers['user-agent'])
    if (!reply) return next()
    res.statusCode = reply.status
    for (const [k, v] of Object.entries(CLI_HEADERS)) res.setHeader(k, v)
    res.end(reply.body)
  }
  return {
    name: 'curl-endpoint',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [curlEndpoint(), react(), tailwindcss()],
  build: {
    // the lazy-loaded 3D chunk (three.js) is large by nature
    chunkSizeWarningLimit: 1300,
  },
})
