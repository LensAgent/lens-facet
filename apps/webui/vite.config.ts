import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const proxyTarget = process.env.VITE_LENS_PROXY_TARGET ?? 'http://127.0.0.1:4317'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4173,
    strictPort: false,
    proxy: {
      '/api': { target: proxyTarget, changeOrigin: false },
      '/health': { target: proxyTarget, changeOrigin: false }
    }
  },
  preview: { port: 4173 },
  build: {
    target: 'es2023',
    sourcemap: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'mantine',
              test: /node_modules[\\/]@mantine[\\/]/
            }
          ]
        }
      }
    }
  }
})
