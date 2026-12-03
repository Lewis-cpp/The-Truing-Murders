// Dev-only: serves src/fx-preview.html. Run: npx vite --config vite.fx-preview.config.ts
import { mergeConfig } from 'vite'
import base from './vite.config'

export default mergeConfig(base, {
  server: { port: 5179, fs: { allow: ['.', '../node_modules', '../public'] } },
})
