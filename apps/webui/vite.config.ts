import vue from '@vitejs/plugin-vue'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const proxyTarget = process.env.VITE_LENS_PROXY_TARGET ?? 'http://127.0.0.1:4317'

export default defineConfig({
  plugins: [vue(), react()],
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
            },
            {
              // The Markdown pipeline is a self-contained tree of about fifty small packages, and it
              // changes only when the renderer does. Left in the entry chunk it added a third to it and
              // invalidated the whole thing on every unrelated edit.
              name: 'markdown',
              test: /node_modules[\\/](?:react-markdown|remark-.*|rehype-.*|micromark.*|mdast-.*|hast-.*|unist-.*|unified|vfile.*|bail|trough|devlop|zwitch|longest-streak|ccount|escape-string-regexp|character-entities.*|decode-named-character-reference|property-information|space-separated-tokens|comma-separated-tokens|html-url-attributes|stringify-entities|trim-lines|is-plain-obj|extend|estree-.*)[\\/]/
            }
          ]
        }
      }
    }
  }
})
