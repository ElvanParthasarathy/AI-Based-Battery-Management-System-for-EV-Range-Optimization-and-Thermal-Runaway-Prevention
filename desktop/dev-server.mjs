import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const deps = path.resolve(process.env.BMS_DEPS || path.join(root, 'node_modules'))
const { createServer } = await import(pathToFileURL(path.join(deps, 'vite/dist/node/index.js')).href)

const backendUrl = (process.env.BMS_BACKEND_URL || 'http://127.0.0.1:8765').replace(/\/$/, '')
const alias = Object.fromEntries(
  ['react-dom', 'react', 'lucide-react'].map(id => [id, path.join(deps, id).replaceAll('\\', '/')])
)

const server = await createServer({
  root,
  configFile: false,
  resolve: { alias },
  esbuild: { jsx: 'automatic' },
  plugins: [
    {
      name: 'bms-dev-runtime',
      transformIndexHtml(html) {
        return html.replace('<html ', '<html data-runtime="python" ')
      }
    }
  ],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.BMS_DEV_PORT || 5173),
    strictPort: false,
    watch: {
      ignored: ['**/release/**', '**/data/**', '**/.git/**', '**/__pycache__/**']
    },
    proxy: {
      '/api': {
        target: backendUrl,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', proxyReq => {
            proxyReq.setHeader('origin', backendUrl)
          })
        }
      }
    }
  }
})

await server.listen()
const address = server.httpServer?.address()
const port = typeof address === 'object' && address ? address.port : 5173
console.log(`BMS Dev UI ready at http://127.0.0.1:${port}/`)

// Shut down cleanly when launched as a child of Electron and the parent exits.
process.stdin.resume()
process.stdin.on('end', () => {
  server.close().finally(() => process.exit(0))
})
process.stdin.on('error', () => {
  server.close().finally(() => process.exit(0))
})
