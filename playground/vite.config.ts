import path from 'node:path'
import { defineConfig } from 'vite'
import WindiCSS from 'vite-plugin-windicss'

export default defineConfig({
  // relative asset paths: works at any address, e.g. GitHub Pages under /drauu-extended/
  base: './',
  resolve: {
    alias: {
      '~/': `${path.resolve(__dirname, 'src')}/`,
      'drauu-extended': path.resolve(__dirname, '../packages/drauu-extended-core/src/index.ts'),
    },
  },
  plugins: [WindiCSS()],
  server: {
    fs: {
      strict: true,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        external: path.resolve(__dirname, 'external.html'),
        session: path.resolve(__dirname, 'session.html'),
        docs: path.resolve(__dirname, 'docs.html'),
      },
    },
  },
  optimizeDeps: {
    exclude: ['drauu-extended'],
  },
})
