import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'exclude-practice',
      apply: 'build',
      generateBundle(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== 'chunk') continue
          for (const id of Object.keys(file.modules)) {
            if (/\/src\/(?:data\/sample\/|preview\/|Playground\.tsx|practice\.css)/.test(id)) {
              this.error('Practice code in a production build: ' + id)
            }
          }
        }
      },
    },
  ],
  server: {
    proxy: {
      '/mainnet/v1/': { target: process.env.RACE_MAINNET_PROXY ?? 'http://127.0.0.1:8788', rewrite: (p) => p.slice(8) },
      '/testnet3/v1/': {
        target: process.env.RACE_TESTNET3_PROXY ?? 'http://127.0.0.1:8789',
        rewrite: (p) => p.slice('/testnet3'.length),
      },
      '/v1/': process.env.RACE_TESTNET_PROXY ?? 'http://127.0.0.1:8787',
    },
  },
})
